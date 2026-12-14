import {
  DeleteCommand,
  type DynamoDBDocumentClient,
  GetCommand,
  type NativeAttributeValue,
  PutCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  isActive,
  type Lock,
  type LockDetails,
  type LockRepo,
} from "../lock-bot";

const toLock = (item: Record<string, NativeAttributeValue>): Lock => ({
  owner: item.Owner,
  created: new Date(item.Created),
  expires: item.Expires ? new Date(item.Expires * 1000) : undefined,
  reason: item.Reason,
});

export default class DynamoDBLockRepo implements LockRepo {
  constructor(
    private readonly documentClient: DynamoDBDocumentClient,
    private readonly resourcesTableName: string,
  ) {}

  async delete(resource: string, channel: string, team: string): Promise<void> {
    await this.documentClient.send(
      new DeleteCommand({
        TableName: this.resourcesTableName,
        Key: { Resource: resource, Group: `${team}#${channel}` },
      }),
    );
  }

  async getAll(channel: string, team: string): Promise<Map<string, Lock>> {
    const result = await this.documentClient.send(
      new QueryCommand({
        TableName: this.resourcesTableName,
        KeyConditionExpression: "#group = :g",
        ExpressionAttributeValues: { ":g": `${team}#${channel}` },
        ExpressionAttributeNames: { "#group": "Group" },
      }),
    );
    const map = new Map<string, Lock>();
    result.Items?.forEach((item) => {
      const lock = toLock(item);
      if (isActive(lock)) map.set(item.Resource, lock);
    });
    return map;
  }

  async getOwner(
    resource: string,
    channel: string,
    team: string,
  ): Promise<string | undefined> {
    const result = await this.documentClient.send(
      new GetCommand({
        TableName: this.resourcesTableName,
        Key: { Resource: resource, Group: `${team}#${channel}` },
      }),
    );
    return result.Item && isActive(toLock(result.Item))
      ? result.Item.Owner
      : undefined;
  }

  async setOwner(
    resource: string,
    owner: string,
    channel: string,
    team: string,
    metadata?: Record<string, string>,
    details: LockDetails = {},
  ): Promise<void> {
    await this.documentClient.send(
      new PutCommand({
        TableName: this.resourcesTableName,
        Item: {
          Resource: resource,
          Group: `${team}#${channel}`,
          Owner: owner,
          Created: new Date().toISOString(),
          Metadata: metadata,
          Expires: details.expires
            ? Math.floor(details.expires.valueOf() / 1000)
            : undefined,
          Reason: details.reason,
        },
      }),
    );
  }
}
