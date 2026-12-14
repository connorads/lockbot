import {
  isActive,
  type Lock,
  type LockDetails,
  type LockRepo,
} from "../lock-bot";

export default class InMemoryLockRepo implements LockRepo {
  private readonly lockMap: Map<string, Lock> = new Map();

  private static readonly separator = "🎱🈂️💟🍐🍚🕕😽🎉⛎4️⃣";

  private static readonly toKey = (
    resource: string,
    channel: string,
    team: string,
  ) => {
    return `${channel}${InMemoryLockRepo.separator}${resource}${InMemoryLockRepo.separator}${team}`;
  };

  private static readonly fromKey = (key: string) => {
    const [channel = "", resource = "", team = ""] = key.split(
      InMemoryLockRepo.separator,
    );
    return { resource, channel, team };
  };

  async delete(resource: string, channel: string, team: string): Promise<void> {
    this.lockMap.delete(InMemoryLockRepo.toKey(resource, channel, team));
  }

  async getAll(channel: string, team: string): Promise<Map<string, Lock>> {
    const all = new Map<string, Lock>();
    this.lockMap.forEach((value, key) => {
      const {
        resource,
        channel: resourceChannel,
        team: resourceTeam,
      } = InMemoryLockRepo.fromKey(key);
      if (
        resourceTeam === team &&
        resourceChannel === channel &&
        isActive(value)
      ) {
        all.set(resource, value);
      }
    });
    return all;
  }

  async getOwner(
    resource: string,
    channel: string,
    team: string,
  ): Promise<string | undefined> {
    const lock = this.lockMap.get(
      InMemoryLockRepo.toKey(resource, channel, team),
    );
    return lock && isActive(lock) ? lock.owner : undefined;
  }

  async setOwner(
    resource: string,
    owner: string,
    channel: string,
    team: string,
    _metadata?: Record<string, string>,
    details: LockDetails = {},
  ): Promise<void> {
    this.lockMap.set(InMemoryLockRepo.toKey(resource, channel, team), {
      owner,
      created: new Date(),
      ...details,
    });
  }
}
