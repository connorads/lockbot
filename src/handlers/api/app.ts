import auth from "basic-auth";
import express from "express";
import { type Lock as StoredLock, toExpiry } from "../../lock-bot";
import { lockRepo } from "./infra";
import {
  authorizer,
  bodyValidator,
  handleErrors,
  paramsValidator,
  parseAllContentAsJson,
} from "./middleware";
import type { Lock } from "./types";

const toResponse = (name: string, { owner, expires, reason }: StoredLock) => ({
  name,
  owner,
  expires: expires?.toISOString(),
  reason,
});

// Express 5 types params as string | string[] to cover repeatable segments;
// these routes only use single :param segments
type ChannelParams = { team: string; channel: string };
type LockParams = ChannelParams & { lock: string };

export const app = express();
app.disable("x-powered-by");

app.use(parseAllContentAsJson);

app.get<ChannelParams>(
  "/api/teams/:team/channels/:channel/locks",
  authorizer,
  async (req, res) => {
    const { team, channel } = req.params;
    const locksMap = await lockRepo.getAll(channel, team);
    const locks = Array.from(locksMap, ([name, lock]) =>
      toResponse(name, lock),
    );
    console.log("Retrieved locks", { locks });
    res.status(200).json(locks);
  },
);

app.get<LockParams>(
  "/api/teams/:team/channels/:channel/locks/:lock",
  authorizer,
  async (req, res) => {
    const { team, channel, lock: lockName } = req.params;
    const existing = await lockRepo.get(lockName, channel, team);
    if (existing) {
      const lock = toResponse(lockName, existing);
      console.log("Retrieved lock", { lock });
      res.status(200).json(lock);
    } else {
      console.log("Lock not found", { lockName });
      res.status(404).json({ message: `${lockName} not found` });
    }
  },
);

app.post<ChannelParams>(
  "/api/teams/:team/channels/:channel/locks",
  authorizer,
  bodyValidator,
  async (req, res) => {
    // authorizer has already rejected requests without valid basic auth
    const username = auth(req)?.name;
    const { channel, team } = req.params;
    const lock = req.body as Lock;
    const expires =
      lock.duration === undefined ? undefined : toExpiry(lock.duration);
    if (lock.owner !== username) {
      const error = `${username} cannot lock for another user ${lock.owner}`;
      console.log("Cannot lock", { username, body: req.body, error });
      res.status(403).json({ message: error });
    } else if (lock.duration !== undefined && !expires) {
      const error = "Invalid duration, use e.g. 30m, 2h or 1d";
      console.log("Cannot lock", { lock, error });
      res.status(400).json({ message: error });
    } else {
      const existing = await lockRepo.get(lock.name, channel, team);
      if (!existing) {
        const details = { expires, reason: lock.reason || undefined };
        await lockRepo.setOwner(
          lock.name,
          lock.owner,
          channel,
          team,
          undefined,
          details,
        );
        const created = toResponse(lock.name, {
          owner: lock.owner,
          created: new Date(),
          ...details,
        });
        console.log("Added lock", { lock: created });
        res.status(201).json(created);
      } else if (existing.owner === lock.owner) {
        console.log("Lock exists", { lock });
        res.status(200).json(toResponse(lock.name, existing));
      } else {
        const error = `${lock.name} is already locked by ${existing.owner}`;
        console.log("Cannot lock", { lock, lockOwner: existing.owner, error });
        res.status(403).json({ message: error });
      }
    }
  },
);

app.delete<LockParams>(
  "/api/teams/:team/channels/:channel/locks/:lock",
  authorizer,
  paramsValidator,
  async (req, res) => {
    const { team, channel, lock: lockName } = req.params;
    const lockOwner = (await lockRepo.get(lockName, channel, team))?.owner;
    if (!lockOwner) {
      console.log("No lock to delete", { lockName });
      res.status(204).end();
    } else if (lockOwner === auth(req)?.name) {
      const lock = { name: lockName, owner: lockOwner } as Lock;
      await lockRepo.delete(lockName, channel, team);
      console.log("Lock deleted", { lock });
      res.status(204).end();
    } else {
      const lock = { name: lockName, owner: lockOwner } as Lock;
      const error = `Cannot unlock ${lock.name}, locked by ${lockOwner}`;
      console.log("Cannot unlock", { lock, error });
      res.status(403).json({ message: error });
    }
  },
);

// Express 5 forwards async handler rejections only to error middleware
// registered after the route, so this must stay below the routes
app.use(handleErrors);
