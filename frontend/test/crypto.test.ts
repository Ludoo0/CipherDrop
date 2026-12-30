import { describe, expect, test } from 'bun:test';
import CryptoJS from 'crypto-js';
import {
  controlMessageForRead,
  createEncryptionContext,
  decryptFile,
  decryptText,
  saltFromEnvelope,
} from '../src/crypto';

const password = 'correct horse battery staple';

describe('v2 encryption', () => {
  test('round-trips text and produces the documented envelope', async () => {
    const context = await createEncryptionContext(password);
    const envelope = await context.encryptText('Hallo Welt – äöü 🔐');
    expect(envelope).toMatch(/^cd2:[\w-]+:[\w-]+:[\w-]+$/);
    expect(await decryptText(envelope, password)).toBe('Hallo Welt – äöü 🔐');
  });

  test('uses a fresh salt and IV for every message', async () => {
    const first = await createEncryptionContext(password);
    const second = await createEncryptionContext(password);
    const a = await first.encryptText('same');
    const b = await second.encryptText('same');
    expect(a).not.toBe(b);
    expect(saltFromEnvelope(a)).not.toBe(saltFromEnvelope(b));
    expect(first.controlmessage).not.toBe(second.controlmessage);
  });

  test('rejects a wrong password', async () => {
    const context = await createEncryptionContext(password);
    const envelope = await context.encryptText('secret');
    await expect(decryptText(envelope, 'wrong password')).rejects.toThrow();
  });

  test('detects tampered ciphertext', async () => {
    const context = await createEncryptionContext(password);
    const envelope = await context.encryptText('secret');
    const start = envelope.lastIndexOf(':') + 1;
    const flipped = envelope[start] === 'A' ? 'B' : 'A';
    const tampered = `${envelope.slice(0, start)}${flipped}${envelope.slice(start + 1)}`;
    await expect(decryptText(tampered, password)).rejects.toThrow();
  });

  test('derives the same control value for reading as for sending', async () => {
    const context = await createEncryptionContext(password);
    const envelope = await context.encryptText('secret');
    const salt = saltFromEnvelope(envelope);
    expect(context.controlmessage).toMatch(/^v2:/);
    expect(await controlMessageForRead(password, 2, salt)).toBe(
      context.controlmessage,
    );
    expect(await controlMessageForRead('wrong password', 2, salt)).not.toBe(
      context.controlmessage,
    );
  });

  test('requires the salt for v2 control values', async () => {
    await expect(controlMessageForRead(password, 2)).rejects.toThrow();
  });

  test('round-trips binary files', async () => {
    const context = await createEncryptionContext(password);
    const bytes = crypto.getRandomValues(new Uint8Array(4096));
    const file = new File([bytes], 'data.bin', { type: '' });
    const encrypted = await context.encryptFile(file);
    expect(encrypted.name).toBe('data.bin');
    expect(encrypted.type).toBe('application/octet-stream');
    expect(await decryptFile(encrypted.data, password)).toEqual(bytes);
  });
});

describe('legacy CryptoJS messages', () => {
  test('decrypts legacy text', async () => {
    const legacy = CryptoJS.AES.encrypt('alte Nachricht', password).toString();
    expect(await decryptText(legacy, password)).toBe('alte Nachricht');
  });

  test('fails on a wrong password for legacy text', async () => {
    const legacy = CryptoJS.AES.encrypt('alte Nachricht', password).toString();
    await expect(decryptText(legacy, 'wrong password')).rejects.toThrow();
  });

  test('decrypts legacy files', async () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const words = CryptoJS.lib.WordArray.create(
      bytes as unknown as number[],
      bytes.length,
    );
    const legacy = CryptoJS.AES.encrypt(words, password).toString();
    expect(await decryptFile(legacy, password)).toEqual(bytes);
  });

  test('computes the legacy control value', async () => {
    const expected = CryptoJS.HmacSHA256(
      'ControlMessage',
      CryptoJS.SHA256(password).toString(),
    ).toString();
    expect(await controlMessageForRead(password, 1)).toBe(expected);
  });
});
