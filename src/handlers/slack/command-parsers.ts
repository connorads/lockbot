const shortFlags: Record<string, string> = {
  "-f": "-f",
  "--force": "-f",
  "-t": "-t",
  "--time": "-t",
  "-r": "-r",
  "--reason": "-r",
};

const isFlag = (token: string) => token in shortFlags;

export const parseCommand = (
  commandText: string | undefined,
): {
  resource: string;
  unrecognised: string[];
  force: boolean;
  duration?: string;
  reason?: string;
} => {
  const tokens = (commandText ?? "").split(/\s+/).filter(Boolean);
  const words: string[] = [];
  let force = false;
  let duration: string | undefined;
  let reason: string | undefined;
  for (
    let token = tokens.shift();
    token !== undefined;
    token = tokens.shift()
  ) {
    const flag = shortFlags[token];
    if (flag === "-f") {
      force = true;
    } else if (flag === "-t") {
      duration = tokens.shift() ?? "";
    } else if (flag === "-r") {
      const end = tokens.findIndex(isFlag);
      reason =
        tokens.splice(0, end === -1 ? tokens.length : end).join(" ") ||
        undefined;
    } else {
      words.push(token);
    }
  }
  const [resource = "", ...unrecognised] = words;
  return { resource, unrecognised, force, duration, reason };
};

export const getFirstParam = (commandText: string | undefined) => {
  const [firstParam = ""] = (commandText ?? "").split(" ");
  return firstParam;
};
