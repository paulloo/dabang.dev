import { DurableObject } from "cloudflare:workers";
import type { Env } from "../env";
import { createDb } from "../db";
import { ensureAlarm, runMessageAlarm } from "./alarm";
import { createMessagingRepository } from "./messaging-repository";
import { dispatchNotifications, getFeishuConfig } from "./notifications";
import { getShopConfig } from "./tiktok";

export class ShopMessageScheduler extends DurableObject<Cloudflare.Env & Env> {
  async ensure(userId: string) {
    if (!userId || userId.length > 128) throw new Error("invalid_owner");
    const owner = await this.ctx.storage.get<string>("owner");
    if (owner && owner !== userId) throw new Error("invalid_owner");
    if (!owner) await this.ctx.storage.put("owner", userId);
    await ensureAlarm(this.ctx.storage);
    return { scheduled: (await this.ctx.storage.getAlarm()) !== null };
  }

  async health() {
    return {
      scheduled: (await this.ctx.storage.getAlarm()) !== null,
      lastRunAt: (await this.ctx.storage.get<number>("lastRunAt")) ?? null,
    };
  }

  override async alarm() {
    const config = getShopConfig(this.env);
    const userId = await this.ctx.storage.get<string>("owner");
    if (!config || !userId || this.env.TIKTOK_SHOP_WEBHOOK_ENABLED !== "true") {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const repo = createMessagingRepository(
      createDb(this.env.HYPERDRIVE_DIRECT),
    );
    try {
      await runMessageAlarm(this.ctx.storage, {
        cleanup: () => repo.cleanup(new Date(), userId),
        dispatch: () =>
          getFeishuConfig(this.env)?.ownerId === userId
            ? dispatchNotifications(repo, config, this.env)
            : Promise.resolve(),
      });
    } catch {
      // A fixed error triggers platform retries without disclosing upstream data.
      throw new Error("shop_message_dispatch_failed");
    }
  }
}
