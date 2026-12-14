import { GetCommand } from "@aws-sdk/lib-dynamodb";
import {
  getFirstParam,
  parseCommand,
} from "../src/handlers/slack/command-parsers";
import LockBot, { type Response } from "../src/lock-bot";
import DynamoDBLockRepo from "../src/storage/dynamodb-lock-repo";
import DynamoDBAccessTokenRepo from "../src/storage/dynamodb-token-repo";
import InMemoryLockRepo from "../src/storage/in-memory-lock-repo";
import InMemoryAccessTokenRepo from "../src/storage/in-memory-token-repo";
import TokenAuthorizer from "../src/token-authorizer";
import {
  createDocumentClient,
  recreateAccessTokenTable,
  recreateResourcesTable,
} from "./utils";

let lockBot: LockBot;
const runAllTests = () => {
  const execute = async (
    input: string,
    params?: { user?: string; channel?: string; team?: string },
  ): Promise<Response> => {
    const tokens = input.split(" ");
    const command = tokens[0];
    const commandText = tokens.slice(1).join(" ");
    const user = params?.user ?? "Connor";
    const channel = params?.channel ?? "general";
    const team = params?.team ?? "our-team";
    if (command === "/locks") {
      return lockBot.locks(channel, team);
    }
    if (command === "/unlock") {
      const { resource, force, unrecognised } = parseCommand(commandText);
      return lockBot.unlock(resource, user, channel, team, {
        force,
        unrecognised,
      });
    }
    if (command === "/lock") {
      const { resource, duration, reason, unrecognised } =
        parseCommand(commandText);
      return lockBot.lock(resource, user, channel, team, {
        duration,
        reason,
        unrecognised,
      });
    }
    if (command === "/lbtoken") {
      const resource = getFirstParam(commandText);
      return lockBot.lbtoken(
        resource,
        user,
        channel,
        team,
        "https://lockbot.app",
      );
    }
    throw Error("Unhandled command");
  };

  const now = new Date("2020-11-23T17:37:14.135Z").getTime();
  beforeAll(() => {
    vi.useFakeTimers();
  });

  beforeEach(() => {
    vi.setSystemTime(now);
  });

  afterAll(() => {
    vi.useRealTimers();
  });

  test("can lock resource", async () => {
    expect(await execute("/lock dev")).toEqual({
      message: "<@Connor> has locked `dev` 🔒",
      destination: "channel",
    });
  });
  test("can lock different resource", async () => {
    expect(await execute("/lock test")).toEqual({
      message: "<@Connor> has locked `test` 🔒",
      destination: "channel",
    });
  });
  test("can lock resource with same name in different channels", async () => {
    await execute("/lock dev");
    expect(await execute("/lock dev", { channel: "random" })).toEqual({
      message: "<@Connor> has locked `dev` 🔒",
      destination: "channel",
    });
  });
  test("cannot lock resource twice", async () => {
    await execute("/lock dev");
    expect(await execute("/lock dev")).toEqual({
      message: "You have already locked `dev` 🔒",
      destination: "user",
    });
  });
  test("cannot lock different resource twice", async () => {
    await execute("/lock test");
    expect(await execute("/lock test")).toEqual({
      message: "You have already locked `test` 🔒",
      destination: "user",
    });
  });
  test("cannot lock someone else's resource", async () => {
    await execute("/lock dev");
    expect(await execute("/lock dev", { user: "Dave" })).toEqual({
      message: "`dev` is already locked by <@Connor> 🔒",
      destination: "user",
    });
  });
  test("cannot lock without providing resource name", async () => {
    expect(await execute("/lock   ")).toEqual({
      message:
        "How to use `/lock`\n\n" +
        "To lock a resource in this channel called `thingy`, use `/lock thingy`\n\n" +
        "_Example:_\n" +
        `> *<@Connor>*: \`/lock dev\`\n` +
        `> *Lockbot*: <@Connor> has locked \`dev\` 🔒\n\n` +
        "Options, in any order:\n" +
        "• `-t, --time <duration>` unlocks automatically after `30m`, `2h`, `1d` etc.\n" +
        "• `-r, --reason <reason>` says why you need it\n\n" +
        "_Example:_ `/lock dev -t 2h -r fixing the build`",
      destination: "user",
    });
  });
  test("can get lock help", async () => {
    expect(await execute("/lock help")).toEqual({
      message:
        "How to use `/lock`\n\n" +
        "To lock a resource in this channel called `thingy`, use `/lock thingy`\n\n" +
        "_Example:_\n" +
        `> *<@Connor>*: \`/lock dev\`\n` +
        `> *Lockbot*: <@Connor> has locked \`dev\` 🔒\n\n` +
        "Options, in any order:\n" +
        "• `-t, --time <duration>` unlocks automatically after `30m`, `2h`, `1d` etc.\n" +
        "• `-r, --reason <reason>` says why you need it\n\n" +
        "_Example:_ `/lock dev -t 2h -r fixing the build`",
      destination: "user",
    });
  });
  test("can lock resource with duration and reason", async () => {
    expect(await execute("/lock dev -t 2h -r fixing the build")).toEqual({
      message:
        "<@Connor> has locked `dev` 🔒" +
        " until <!date^1606160234^{date_pretty} {time}|Mon, 23 Nov 2020 19:37:14 GMT>" +
        " — fixing the build",
      destination: "channel",
    });
  });
  test("can lock resource with flags in any order", async () => {
    expect(await execute("/lock -r fixing the build -t 2h dev")).toEqual({
      message:
        "<@Connor> has locked `dev` 🔒" +
        " until <!date^1606160234^{date_pretty} {time}|Mon, 23 Nov 2020 19:37:14 GMT>" +
        " — fixing the build",
      destination: "channel",
    });
  });
  test("can lock resource with flags on separate lines", async () => {
    expect(await execute("/lock dev\n-r fixing\tthe build")).toEqual({
      message: "<@Connor> has locked `dev` 🔒 — fixing the build",
      destination: "channel",
    });
  });
  test("can lock resource with long flags", async () => {
    expect(
      await execute("/lock --reason fixing the build --time 2h dev"),
    ).toEqual({
      message:
        "<@Connor> has locked `dev` 🔒" +
        " until <!date^1606160234^{date_pretty} {time}|Mon, 23 Nov 2020 19:37:14 GMT>" +
        " — fixing the build",
      destination: "channel",
    });
  });
  test("hints usage for unrecognised lock words", async () => {
    const { message, destination } = await execute("/lock dev 2h");
    expect(destination).toBe("user");
    expect(message).toMatch(
      /^Not sure what `2h` means 🤔\n\nHow to use `\/lock`/,
    );
    expect(await execute("/locks")).toEqual({
      message: "No active locks in this channel 🔓",
      destination: "user",
    });
  });
  test("can lock resource with reason only", async () => {
    expect(await execute("/lock dev -r 2 things to test")).toEqual({
      message: "<@Connor> has locked `dev` 🔒 — 2 things to test",
      destination: "channel",
    });
  });
  test("can lock resource with reason containing dashes", async () => {
    expect(await execute("/lock dev -r upgrade -v bug -t 05m")).toEqual({
      message:
        "<@Connor> has locked `dev` 🔒" +
        " until <!date^1606153334^{date_pretty} {time}|Mon, 23 Nov 2020 17:42:14 GMT>" +
        " — upgrade -v bug",
      destination: "channel",
    });
  });
  test("does not broadcast mentions in reason", async () => {
    expect(await execute("/lock dev -r <!here> deploying")).toEqual({
      message: "<@Connor> has locked `dev` 🔒 — &lt;!here> deploying",
      destination: "channel",
    });
  });
  test("treats empty reason as no reason", async () => {
    expect(await execute("/lock dev -r -t 2h")).toEqual({
      message:
        "<@Connor> has locked `dev` 🔒" +
        " until <!date^1606160234^{date_pretty} {time}|Mon, 23 Nov 2020 19:37:14 GMT>",
      destination: "channel",
    });
  });
  test("ignores force flag on lock", async () => {
    expect(await execute("/lock dev --force")).toEqual({
      message: "<@Connor> has locked `dev` 🔒",
      destination: "channel",
    });
  });
  test.each([
    ["/lock dev -t 2x"],
    ["/lock dev -t 0h"],
    ["/lock dev -t"],
    ["/lock dev -t 99999999999d"],
  ])("cannot lock with invalid duration (%s)", async (input) => {
    expect(await execute(input)).toEqual({
      message:
        "Invalid duration for `-t`/`--time`, use e.g. `30m`, `2h` or `1d`",
      destination: "user",
    });
  });
  test("can list lock with duration and reason", async () => {
    await execute("/lock -t 30m dev -r demo");
    expect(await execute("/locks")).toEqual({
      message:
        "Active locks in this channel:\n" +
        "> `dev` is locked by <@Connor> 🔒" +
        " _<!date^1606153034^{date_pretty} {time}|Mon, 23 Nov 2020 17:37:14 GMT>_" +
        " until <!date^1606154834^{date_pretty} {time}|Mon, 23 Nov 2020 18:07:14 GMT>" +
        " — demo",
      destination: "user",
    });
  });
  test("lock is kept until it expires", async () => {
    await execute("/lock dev -t 1d");
    vi.setSystemTime(now + 24 * 60 * 60 * 1000 - 1000);
    expect(await execute("/lock dev", { user: "Dave" })).toEqual({
      message: "`dev` is already locked by <@Connor> 🔒",
      destination: "user",
    });
  });
  test("lock is released when it expires", async () => {
    await execute("/lock dev -t 1d");
    vi.setSystemTime(now + 24 * 60 * 60 * 1000 + 1000);
    expect(await execute("/locks")).toEqual({
      message: "No active locks in this channel 🔓",
      destination: "user",
    });
    expect(await execute("/unlock dev")).toEqual({
      message: "`dev` is already unlocked 🔓",
      destination: "user",
    });
    expect(await execute("/lock dev", { user: "Dave" })).toEqual({
      message: "<@Dave> has locked `dev` 🔒",
      destination: "channel",
    });
  });
  test("unlock unlocked resource", async () => {
    expect(await execute("/unlock dev")).toEqual({
      message: "`dev` is already unlocked 🔓",
      destination: "user",
    });
  });
  test("can unlock resource", async () => {
    await execute("/lock dev");
    expect(await execute("/unlock dev")).toEqual({
      message: "<@Connor> has unlocked `dev` 🔓",
      destination: "channel",
    });
  });
  test("can unlock different resource", async () => {
    await execute("/lock test");
    expect(await execute("/unlock test")).toEqual({
      message: "<@Connor> has unlocked `test` 🔓",
      destination: "channel",
    });
  });
  test("cannot unlock resource with same name from a different channel", async () => {
    await execute("/lock dev");
    await execute("/unlock dev", { channel: "random" });
    expect(await execute("/locks")).toEqual({
      message:
        "Active locks in this channel:\n> `dev` is locked by <@Connor> 🔒" +
        " _<!date^1606153034^{date_pretty} {time}|Mon, 23 Nov 2020 17:37:14 GMT>_",
      destination: "user",
    });
  });
  test("cannot unlock someone else's resource", async () => {
    await execute("/lock test");
    expect(await execute("/unlock test", { user: "Dave" })).toEqual({
      message: "Cannot unlock `test`, locked by <@Connor> 🔒",
      destination: "user",
    });
  });
  test("cannot unlock someone else's resource (different user and resource)", async () => {
    await execute("/lock dev", { user: "Dave" });
    expect(await execute("/unlock dev")).toEqual({
      message: "Cannot unlock `dev`, locked by <@Dave> 🔒",
      destination: "user",
    });
  });
  test("can force unlock someone else's resource (different user and resource)", async () => {
    await execute("/lock dev", { user: "Dave" });
    expect(await execute("/unlock dev -f")).toEqual({
      message:
        "<@Connor> has force unlocked `dev` 🔓 which was locked by <@Dave>",
      destination: "channel",
    });
  });
  test("can force unlock with flag before resource", async () => {
    await execute("/lock dev", { user: "Dave" });
    expect(await execute("/unlock -f dev")).toEqual({
      message:
        "<@Connor> has force unlocked `dev` 🔓 which was locked by <@Dave>",
      destination: "channel",
    });
  });
  test("can force unlock with long flag", async () => {
    await execute("/lock dev", { user: "Dave" });
    expect(await execute("/unlock dev --force")).toEqual({
      message:
        "<@Connor> has force unlocked `dev` 🔓 which was locked by <@Dave>",
      destination: "channel",
    });
  });
  test("hints usage for unrecognised unlock words", async () => {
    await execute("/lock dev", { user: "Dave" });
    const { message, destination } = await execute("/unlock dev force");
    expect(destination).toBe("user");
    expect(message).toMatch(
      /^Not sure what `force` means 🤔\n\nHow to use `\/unlock`/,
    );
  });
  test("ignores lock flags on unlock", async () => {
    await execute("/lock dev");
    expect(await execute("/unlock dev -t 2h -r done")).toEqual({
      message: "<@Connor> has unlocked `dev` 🔓",
      destination: "channel",
    });
  });
  test("can force unlock own resource", async () => {
    await execute("/lock dev");
    expect(await execute("/unlock dev -f")).toEqual({
      message: "<@Connor> has unlocked `dev` 🔓",
      destination: "channel",
    });
  });
  test("cannot unlock without providing resource name", async () => {
    expect(await execute("/unlock   ")).toEqual({
      message:
        "How to use `/unlock`\n\n" +
        "To unlock a resource in this channel called `thingy`, use `/unlock thingy`\n\n" +
        "_Example:_\n" +
        `> *<@Connor>*: \`/unlock dev\`\n` +
        `> *Lockbot*: <@Connor> has unlocked \`dev\` 🔓\n\n` +
        "To force unlock a resource locked by someone else, use `/unlock thingy -f` or `/unlock thingy --force`",
      destination: "user",
    });
  });
  test("can get unlock help", async () => {
    expect(await execute("/unlock help")).toEqual({
      message:
        "How to use `/unlock`\n\n" +
        "To unlock a resource in this channel called `thingy`, use `/unlock thingy`\n\n" +
        "_Example:_\n" +
        `> *<@Connor>*: \`/unlock dev\`\n` +
        `> *Lockbot*: <@Connor> has unlocked \`dev\` 🔓\n\n` +
        "To force unlock a resource locked by someone else, use `/unlock thingy -f` or `/unlock thingy --force`",
      destination: "user",
    });
  });
  test("can lock, unlock and lock resource", async () => {
    await execute("/lock dev");
    await execute("/unlock dev");
    expect(await execute("/lock dev")).toEqual({
      message: "<@Connor> has locked `dev` 🔒",
      destination: "channel",
    });
  });
  test("can list locks when no locks", async () => {
    expect(await execute("/locks")).toEqual({
      message: "No active locks in this channel 🔓",
      destination: "user",
    });
  });
  test("can list locks one lock exists", async () => {
    await execute("/lock dev");
    expect(await execute("/locks")).toEqual({
      message:
        "Active locks in this channel:\n" +
        "> `dev` is locked by <@Connor> 🔒" +
        " _<!date^1606153034^{date_pretty} {time}|Mon, 23 Nov 2020 17:37:14 GMT>_",
      destination: "user",
    });
  });
  test("can list locks one lock exists different user", async () => {
    await execute("/lock dev", { user: "Dave" });
    expect(await execute("/locks")).toEqual({
      message:
        "Active locks in this channel:\n" +
        "> `dev` is locked by <@Dave> 🔒" +
        " _<!date^1606153034^{date_pretty} {time}|Mon, 23 Nov 2020 17:37:14 GMT>_",
      destination: "user",
    });
  });
  test("can list multiple locks", async () => {
    await execute("/lock dev");
    await execute("/lock test", { user: "Dave" });
    expect(await execute("/locks")).toEqual({
      message:
        "Active locks in this channel:\n" +
        "> `dev` is locked by <@Connor> 🔒" +
        " _<!date^1606153034^{date_pretty} {time}|Mon, 23 Nov 2020 17:37:14 GMT>_\n" +
        "> `test` is locked by <@Dave> 🔒" +
        " _<!date^1606153034^{date_pretty} {time}|Mon, 23 Nov 2020 17:37:14 GMT>_",
      destination: "user",
    });
  });
  test("cannot see locks in other channels", async () => {
    await execute("/lock dev");
    await execute("/lock test", { user: "Dave" });
    expect(await execute("/locks", { channel: "random" })).toEqual({
      message: "No active locks in this channel 🔓",
      destination: "user",
    });
  });
  test("cannot see locks in the same channel on another team", async () => {
    await execute("/lock dev");
    await execute("/lock test", { user: "Dave" });
    expect(await execute("/locks", { team: "another-team" })).toEqual({
      message: "No active locks in this channel 🔓",
      destination: "user",
    });
  });

  test("get access token help", async () => {
    expect(await execute("/lbtoken")).toEqual({
      message:
        "How to use `/lbtoken`\n\n" +
        "To generate a new access token for the Lockbot API use `/lbtoken new`\n\n" +
        "• The token is scoped to your user `Connor`, this team `our-team` and this channel `general`\n" +
        "• Make a note of your token as it won't be displayed again\n" +
        "• If you generate a new token in this channel it will invalidate the existing token for this channel\n\n" +
        "The API is secured using basic access authentication. To authenticate with the API you must set a header:\n" +
        "```Authorization: Basic <credentials>```\n" +
        "where `<credentials>` is `user:token` base64 encoded\n\n" +
        "Explore the Lockbot API with OpenAPI 3 and Swagger UI: https://lockbot.app/api-docs",
      destination: "user",
    });
  });

  test("get new access token", async () => {
    const { message, destination } = await execute("/lbtoken new");
    expect(destination).toBe("user");
    expect(message).toContain("Here is your new access token");
    expect(message).toContain("> Fetch all locks 📜\n");
    expect(message).toContain(
      "curl --request GET 'https://lockbot.app/api/teams/our-team/channels/general/locks'",
    );
    expect(message).toContain("> Fetch lock `dev` 👀\n");
    expect(message).toContain(
      "curl --request GET 'https://lockbot.app/api/teams/our-team/channels/general/locks/dev'",
    );
    expect(message).toContain("> Create lock `dev` 🔒\n");
    expect(message).toContain(
      "curl --request POST 'https://lockbot.app/api/teams/our-team/channels/general/locks'",
    );
    expect(message).toContain("> Delete lock `dev` 🔓\n");
    expect(message).toContain(
      "curl --request DELETE 'https://lockbot.app/api/teams/our-team/channels/general/locks/dev'",
    );
  });
};

describe("in memory lock repo", () => {
  beforeEach(() => {
    lockBot = new LockBot(
      new InMemoryLockRepo(),
      new TokenAuthorizer(new InMemoryAccessTokenRepo()),
    );
  });
  runAllTests();
});

describe("dynamodb lock repo", () => {
  const resourcesTableName = "lock-bot-tests-resources";
  const accessTokenTableName = "lock-bot-tests-tokens";
  const documentClient = createDocumentClient();
  beforeEach(async () => {
    await recreateResourcesTable(resourcesTableName);
    await recreateAccessTokenTable(accessTokenTableName);
    lockBot = new LockBot(
      new DynamoDBLockRepo(documentClient, resourcesTableName),
      new TokenAuthorizer(
        new DynamoDBAccessTokenRepo(documentClient, accessTokenTableName),
      ),
    );
  });
  runAllTests();

  test("stores expiry as epoch seconds for DynamoDB TTL", async () => {
    await lockBot.lock("dev", "Connor", "general", "our-team", {
      duration: "1h",
    });
    const { Item } = await documentClient.send(
      new GetCommand({
        TableName: resourcesTableName,
        Key: { Resource: "dev", Group: "our-team#general" },
      }),
    );
    expect(Item?.Expires).toBe(1606153034 + 60 * 60);
  });
});
