const isFlag = (token: string) => ["-f", "-t", "-r"].includes(token);

export const parseCommand = (
  commandText: string | undefined,
): { resource: string; force: boolean; duration?: string; reason?: string } => {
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
    if (token === "-f") {
      force = true;
    } else if (token === "-t") {
      duration = tokens.shift() ?? "";
    } else if (token === "-r") {
      const end = tokens.findIndex(isFlag);
      reason =
        tokens.splice(0, end === -1 ? tokens.length : end).join(" ") ||
        undefined;
    } else {
      words.push(token);
    }
  }
  return { resource: words[0] ?? "", force, duration, reason };
};

export const getFirstParam = (commandText: string | undefined) => {
  const [firstParam = ""] = (commandText ?? "").split(" ");
  return firstParam;
};
