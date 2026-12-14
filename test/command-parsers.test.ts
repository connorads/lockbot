import {
  getFirstParam,
  parseCommand,
} from "../src/handlers/slack/command-parsers";

describe("parseCommand", () => {
  it("defaults to an empty resource when the command text is undefined", () => {
    expect(parseCommand(undefined)).toEqual({
      resource: "",
      unrecognised: [],
      force: false,
    });
  });
  it("parses a resource without options", () => {
    expect(parseCommand("dev")).toEqual({
      resource: "dev",
      unrecognised: [],
      force: false,
    });
  });
  it("parses the force flag", () => {
    expect(parseCommand("dev --force")).toEqual({
      resource: "dev",
      unrecognised: [],
      force: true,
    });
  });
  it("parses duration and reason in any order", () => {
    expect(parseCommand("-t 2h dev -r fixing the build")).toEqual({
      resource: "dev",
      unrecognised: [],
      force: false,
      duration: "2h",
      reason: "fixing the build",
    });
  });
  it("collects words after the resource as unrecognised", () => {
    expect(parseCommand("dev 2h force")).toEqual({
      resource: "dev",
      unrecognised: ["2h", "force"],
      force: false,
    });
  });
});

describe("getFirstParam", () => {
  it("returns an empty string when the command text is undefined", () => {
    expect(getFirstParam(undefined)).toBe("");
  });
  it("returns an empty string for empty command text", () => {
    expect(getFirstParam("")).toBe("");
  });
  it("returns only the first parameter", () => {
    expect(getFirstParam("dev 2")).toBe("dev");
  });
});
