import type { Request, Response } from "express";
import { getUserByName } from "@/Utils/Database";
import { env } from "@/Utils/env";

// Verified against when the user does not exist, so unknown usernames take as
// long as wrong passwords and cannot be told apart by response time.
const dummyHash = Bun.password.hash(crypto.randomUUID(), {
  algorithm: "bcrypt",
  cost: 12,
});

export async function userLoginHandler(req: Request, res: Response) {
  const { username, password } = req.body;
  const user = await getUserByName(username);
  const passwordMatches = await Bun.password.verify(
    password,
    user?.passwordhash ?? (await dummyHash),
  );
  if (!user || !passwordMatches) {
    return res.status(401).json({ error: "Invalid username or password" });
  }

  return req.session.regenerate((error) => {
    if (error)
      return res.status(500).json({ error: "Could not start session" });
    req.session.isLoggedIn = true;
    req.session.username = user.username;
    req.session.admin = Boolean(user.isadmin);
    return req.session.save((saveError) => {
      if (saveError)
        return res.status(500).json({ error: "Could not save session" });
      return res
        .status(200)
        .json({ message: "Login successful", userName: user.username });
    });
  });
}

export async function userLogoutHandler(req: Request, res: Response) {
  return req.session.destroy((error) => {
    if (error) return res.status(500).json({ error: "Could not end session" });
    res.clearCookie("cipherdrop.sid", {
      httpOnly: true,
      sameSite: "lax",
      secure: env.COOKIE_SECURE,
    });
    return res.status(200).json({ message: "Logout successful" });
  });
}
