import type { UserRecord, RoomRecord } from "../types/records";
import { resolve } from "node:path";
import { Database } from "../database/index";
import { hash, production } from "./security";
import {
  ADMIN_PERMISSIONS,
  OPERATOR_PERMISSIONS,
} from "../../shared/utils/permissions";
import { staffPasswordError } from "../../shared/utils/staffPassword";
if (production && !process.env.DATABASE_URL)
  throw new Error("Production requires DATABASE_URL for PostgreSQL.");
export const db = new Database({
  url: process.env.DATABASE_URL,
  file: resolve(process.env.DATA_DIR || ".data", "game.sqlite"),
});
export const get = db.get.bind(db);
export const all = db.all.bind(db);
export const run = db.run.bind(db);
export const getForUpdate = db.getForUpdate.bind(db);
export const transaction = db.transaction.bind(db);
async function initializeDatabase() {
  await db.initialized();
  await transaction(async () => {
    if (db.postgres) await run("SELECT pg_advisory_xact_lock(746321, 1)");
    const adminUsername = process.env.ADMIN_USERNAME || "admin";
    let superAdmin = await get<UserRecord>(
      "SELECT * FROM users WHERE is_super_admin=1",
    );
    if (!superAdmin) {
      superAdmin = await get<UserRecord>(
        "SELECT * FROM users WHERE role='admin' AND lower(username)=lower(?)",
        adminUsername,
      );
      if (!superAdmin && (await get("SELECT id FROM users WHERE role='admin'")))
        throw new Error(
          "Set ADMIN_USERNAME to the existing admin that should become Super Admin.",
        );
      if (!superAdmin) {
        const password = process.env.ADMIN_PASSWORD || "MidnightAdmin123!";
        const error = staffPasswordError({
          firstName: "Room",
          lastName: "Host",
          password,
        });
        if (error) throw new Error("ADMIN_PASSWORD: " + error);
        const email = (process.env.ADMIN_EMAIL || "admin@local.invalid")
          .trim()
          .toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
          throw new Error("ADMIN_EMAIL must be a valid email address.");
        superAdmin = await get<UserRecord>(
          "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified,role,is_super_admin,balance) VALUES(?,?,?,?,?,?,1,'admin',1,0) RETURNING *",
          adminUsername,
          hash(password),
          "Room",
          "Host",
          "",
          email,
        );
      } else
        await run(
          "UPDATE users SET is_super_admin=1,active=1,staff_role_id=NULL WHERE id=?",
          superAdmin.id,
        );
      for (const [name, permissions] of [
        ["Admin", ADMIN_PERMISSIONS],
        ["Operator", OPERATOR_PERMISSIONS],
      ] as const) {
        let role = await get<{ id: number }>(
          "SELECT id FROM staff_roles WHERE lower(name)=lower(?)",
          name,
        );
        if (!role) {
          role = await get<{ id: number }>(
            "INSERT INTO staff_roles(name) VALUES(?) RETURNING id",
            name,
          );
          for (const permission of permissions)
            await run(
              "INSERT INTO role_permissions(role_id,permission) VALUES(?,?)",
              role!.id,
              permission,
            );
        }
        if (name === "Admin")
          await run(
            "UPDATE users SET staff_role_id=? WHERE role='admin' AND is_super_admin=0 AND staff_role_id IS NULL",
            role!.id,
          );
      }
    }
    if (
      !production &&
      !(await get<UserRecord>(
        "SELECT id FROM users WHERE lower(username)=lower(?)",
        "player",
      ))!
    )
      await run(
        "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified) VALUES(?,?,?,?,?,?,1)",
        "player",
        hash("MidnightPlayer123!"),
        "Alex",
        "Reyes",
        "1995-01-01",
        "player@local.invalid",
      );
    if (!production && !(await get("SELECT id FROM users WHERE lower(username)=lower(?)", "player_zero")))
      await run(
        "INSERT INTO users(username,password,first_name,last_name,birthdate,email,verified,balance) VALUES(?,?,?,?,?,?,1,0)",
        "player_zero",
        hash("MidnightPlayer123!"),
        "Sam",
        "Reyes",
        "1995-01-01",
        "player_zero@local.invalid",
      );
    if (!(await get<RoomRecord>("SELECT id FROM rooms LIMIT 1"))!) {
      for (const [name, subtitle, duration, min, max] of [
        [
          "The Golden Room",
          "The original. Always a good place to start.",
          30,
          1000,
          100000,
        ],
        [
          "Midnight Club",
          "For the night owls and the bold calls.",
          45,
          5000,
          200000,
        ],
        [
          "The High Table",
          "Bigger pools. Same three coins.",
          60,
          10000,
          500000,
        ],
      ] as const)
        await run(
          "INSERT INTO rooms(name,subtitle,duration,min_bet,max_bet) VALUES(?,?,?,?,?)",
          name,
          subtitle,
          duration,
          min,
          max,
        );
    }
  });
}

// Nitro plugins are invoked synchronously; finish initialization before this module loads.
await initializeDatabase();
// Presence must be re-established by clients after a server restart.
await run("DELETE FROM room_presence");
