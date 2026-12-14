import serverlessExpress from "@codegenie/serverless-express";
import { getFirstParam, parseCommand } from "./command-parsers";
import handleCommand from "./handle-command";
import { app, expressReceiver, lockBot, prefix, url } from "./infra";

app.command(
  `/${prefix}locks`,
  handleCommand((command) =>
    lockBot.locks(command.channel_id, command.team_id),
  ),
);
app.command(
  `/${prefix}lock`,
  handleCommand((command) => {
    const { resource, duration, reason, unrecognised } = parseCommand(
      command.text,
    );
    return lockBot.lock(
      resource,
      command.user_id,
      command.channel_id,
      command.team_id,
      { duration, reason, unrecognised },
      {
        User: command.user_name,
        Channel: command.channel_name,
        Team: command.team_domain,
      },
    );
  }),
);
app.command(
  `/${prefix}unlock`,
  handleCommand((command) => {
    const { resource, force, unrecognised } = parseCommand(command.text);
    return lockBot.unlock(
      resource,
      command.user_id,
      command.channel_id,
      command.team_id,
      { force, unrecognised },
    );
  }),
);
app.command(
  `/${prefix}lbtoken`,
  handleCommand((command) =>
    lockBot.lbtoken(
      getFirstParam(command.text),
      command.user_id,
      command.channel_id,
      command.team_id,
      url,
    ),
  ),
);

exports.handler = serverlessExpress({ app: expressReceiver.app });
