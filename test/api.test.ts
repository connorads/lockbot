import request from "supertest";
import DynamoDBAccessTokenRepo from "../src/storage/dynamodb-token-repo";
import TokenAuthorizer from "../src/token-authorizer";
import {
  createDocumentClient,
  recreateAccessTokenTable,
  recreateResourcesTable,
} from "./utils";

let credentials1: string;
let credentials2: string;
describe("dynamodb token repo", () => {
  const accessTokenTableName = "dev-lockbot-tokens";
  const resourcesTableName = "dev-lockbot-resources";
  beforeEach(async () => {
    await recreateAccessTokenTable(accessTokenTableName);
    await recreateResourcesTable(resourcesTableName);
    const tokenAuthorizer = new TokenAuthorizer(
      new DynamoDBAccessTokenRepo(createDocumentClient(), accessTokenTableName),
    );
    const createToken = (user: string) =>
      tokenAuthorizer.createAccessToken(user, "C012345ABCD", "T012345WXYZ");

    const token1 = await createToken("U012345MNOP");
    credentials1 = Buffer.from(`U012345MNOP:${token1}`).toString("base64");

    const token2 = await createToken("U012345QRST");
    credentials2 = Buffer.from(`U012345QRST:${token2}`).toString("base64");
  });

  const server = request("http://localhost:3000");

  test.each([
    [server.get("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")],
    [server.post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")],
    [server.delete("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/yo")],
  ])("Missing basic auth (%#)", async (apiCall) => {
    const res = await apiCall;

    expect(res.status).toBe(401);
    expect(res.text).toBe(JSON.stringify({ message: "Missing basic auth" }));
  });

  test.each([
    [server.get("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")],
    [server.post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")],
    [server.delete("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/yo")],
  ])("Invalid credentials (%#)", async (apiCall) => {
    const invalidCredentials =
      Buffer.from(`h4ck3r:b4dt0k3n`).toString("base64");

    const res = await apiCall.set(
      "Authorization",
      `Basic ${invalidCredentials}`,
    );

    expect(res.status).toBe(401);
    expect(res.text).toBe(JSON.stringify({ message: "Unauthorized" }));
  });

  test.each([
    [server.get("/dev/api/teams/T012345WXYZ/channels/C012345EFGH/locks")],
    [server.post("/dev/api/teams/T012345WXYZ/channels/C012345EFGH/locks")],
    [server.delete("/dev/api/teams/T012345WXYZ/channels/C012345EFGH/locks/yo")],
  ])("Valid credentials, incorrect channel (%#)", async (apiCall) => {
    const res = await apiCall.set("Authorization", `Basic ${credentials1}`);

    expect(res.status).toBe(401);
    expect(res.text).toBe(JSON.stringify({ message: "Unauthorized" }));
  });

  test("Get non-existent locks", async () => {
    const res = await server
      .get("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`);

    expect(res.status).toBe(200);
    expect(res.text).toBe(JSON.stringify([]));
  });

  test("Get non-existent lock", async () => {
    const res = await server
      .get("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/dev")
      .set("Authorization", `Basic ${credentials1}`);

    expect(res.status).toBe(404);
    expect(res.text).toBe(JSON.stringify({ message: "dev not found" }));
  });

  test("Create lock", async () => {
    const res = await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send('{ "name": "dev", "owner": "U012345MNOP" }');

    expect(res.status).toBe(201);
    expect(res.text).toBe(
      JSON.stringify({ name: "dev", owner: "U012345MNOP" }),
    );
  });

  test("Get lock", async () => {
    await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "dev", owner: "U012345MNOP" });

    const res = await server
      .get("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/dev")
      .set("Authorization", `Basic ${credentials1}`);

    expect(res.status).toBe(200);
    expect(res.text).toBe(
      JSON.stringify({ name: "dev", owner: "U012345MNOP" }),
    );
  });

  test("Create lock with duration and reason, get lock", async () => {
    const before = Date.now();
    const created = await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({
        name: "dev",
        owner: "U012345MNOP",
        duration: "2h",
        reason: "fixing the build",
      });
    const res = await server
      .get("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/dev")
      .set("Authorization", `Basic ${credentials1}`);

    expect(created.status).toBe(201);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      name: "dev",
      owner: "U012345MNOP",
      expires: expect.any(String),
      reason: "fixing the build",
    });
    const twoHours = 2 * 60 * 60 * 1000;
    const expires = Date.parse(res.body.expires);
    expect(expires).toBeGreaterThanOrEqual(before + twoHours - 1000);
    expect(expires).toBeLessThanOrEqual(Date.now() + twoHours);
    expect(created.body).toEqual(res.body);
  });

  test("Cannot create lock with invalid duration", async () => {
    const res = await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "dev", owner: "U012345MNOP", duration: "2x" });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      message: "Invalid duration, use e.g. 30m, 2h or 1d",
    });
  });

  test("Create two locks, get locks", async () => {
    await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "dev", owner: "U012345MNOP" });
    await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "test", owner: "U012345MNOP" });
    const res = await server
      .get("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`);

    expect(res.status).toBe(200);
    expect(res.text).toBe(
      JSON.stringify([
        { name: "dev", owner: "U012345MNOP" },
        { name: "test", owner: "U012345MNOP" },
      ]),
    );
  });

  test("Non-json payload", async () => {
    const res = await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send("/");

    expect(res.status).toBe(400);
    // The token/quote part of the JSON parse error varies across V8
    // versions; the "is not valid JSON" suffix is stable on Node 20+
    expect(JSON.parse(res.text)).toEqual({
      message: expect.stringContaining("is not valid JSON"),
    });
  });

  test.each([
    [
      { name: "dev" },
      {
        message:
          'required property "owner"\n' +
          "└─ cannot decode undefined, should be string",
      },
    ],
    [
      { owner: "U012345MNOP" },
      {
        message:
          'required property "name"\n' +
          "└─ cannot decode undefined, should be string",
      },
    ],
    [
      { name: "", owner: "U012345MNOP" },
      {
        message:
          'required property "name"\n' +
          '└─ cannot decode "", should be NonEmptyWhitespaceFreeString',
      },
    ],
    [
      { name: "   ", owner: "U012345MNOP" },
      {
        message:
          'required property "name"\n' +
          '└─ cannot decode "   ", should be NonEmptyWhitespaceFreeString',
      },
    ],
    [
      { name: "dev 1", owner: "U012345MNOP" },
      {
        message:
          'required property "name"\n' +
          '└─ cannot decode "dev 1", should be NonEmptyWhitespaceFreeString',
      },
    ],
    [
      { name: "dev", owner: "" },
      {
        message:
          'required property "owner"\n' +
          '└─ cannot decode "", should be NonEmptyWhitespaceFreeString',
      },
    ],
    [
      { name: "dev", owner: "   " },
      {
        message:
          'required property "owner"\n' +
          '└─ cannot decode "   ", should be NonEmptyWhitespaceFreeString',
      },
    ],
    [
      { name: "dev", owner: "connor ads" },
      {
        message:
          'required property "owner"\n' +
          '└─ cannot decode "connor ads", should be NonEmptyWhitespaceFreeString',
      },
    ],
    [
      {},
      {
        message:
          'required property "name"\n' +
          "└─ cannot decode undefined, should be string\n" +
          'required property "owner"\n' +
          "└─ cannot decode undefined, should be string",
      },
    ],
  ])("Cannot create lock with bad json payload %p", async (payload, expectedResponseBody) => {
    const res = await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send(payload);

    expect(res.status).toBe(400);
    expect(res.text).toBe(JSON.stringify(expectedResponseBody));
  });

  test("Cannot create lock for someone else", async () => {
    const res = await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "dev", owner: "U012345QRST" });

    expect(res.status).toBe(403);
    expect(res.text).toBe(
      JSON.stringify({
        message: "U012345MNOP cannot lock for another user U012345QRST",
      }),
    );
  });

  test("Can lock your existing lock", async () => {
    await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "dev", owner: "U012345MNOP" });
    const res = await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "dev", owner: "U012345MNOP" });

    expect(res.status).toBe(200);
    expect(res.text).toBe(
      JSON.stringify({ name: "dev", owner: "U012345MNOP" }),
    );
  });

  test("Cannot lock someone else's existing lock", async () => {
    await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials2}`)
      .send({ name: "dev", owner: "U012345QRST" });
    const res = await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "dev", owner: "U012345MNOP" });

    expect(res.status).toBe(403);
    expect(res.text).toBe(
      JSON.stringify({ message: "dev is already locked by U012345QRST" }),
    );
  });

  test("Create lock, delete lock, get locks", async () => {
    await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`)
      .send({ name: "dev", owner: "U012345MNOP" });

    await server
      .delete("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/dev")
      .set("Authorization", `Basic ${credentials1}`)
      .expect(204);

    const res = await server
      .get("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials1}`);
    expect(res.status).toBe(200);
    expect(res.text).toBe(JSON.stringify([]));
  });

  test("Cannot delete lock with bad route", async () => {
    const res = await server
      .delete("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/dev 1")
      .set("Authorization", `Basic ${credentials1}`);

    expect(res.status).toBe(400);
    expect(res.text).toBe(
      JSON.stringify({
        message:
          'required property "lock"\n' +
          '└─ cannot decode "dev 1", should be NonEmptyWhitespaceFreeString',
      }),
    );
  });

  test("Delete non-existant lock", async () => {
    const res = await server
      .delete("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/dev")
      .set("Authorization", `Basic ${credentials1}`);

    expect(res.status).toBe(204);
  });

  test("Cannot delete someone else's existing lock", async () => {
    await server
      .post("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks")
      .set("Authorization", `Basic ${credentials2}`)
      .send({ name: "dev", owner: "U012345QRST" });

    const res = await server
      .delete("/dev/api/teams/T012345WXYZ/channels/C012345ABCD/locks/dev")
      .set("Authorization", `Basic ${credentials1}`);

    expect(res.status).toBe(403);
    expect(res.text).toBe(
      JSON.stringify({ message: "Cannot unlock dev, locked by U012345QRST" }),
    );
  });
});
