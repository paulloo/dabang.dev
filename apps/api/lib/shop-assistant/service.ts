import { z } from "zod";
import { createTikTokClient, refreshSellerTokens } from "./client";
import { decryptTokens, encryptTokens } from "./crypto";
import { IntegrationError } from "./http";
import type {
  MessagingRepository,
  StoredConnection,
  StoredShop,
} from "./messaging-repository";
import {
  sellerTokenSchema,
  type ShopConfig,
  type TokenFetcher,
} from "./tiktok";
export const customerServiceScope = "seller.customer_service";
export function createMessagingService(
  repo: MessagingRepository,
  config: ShopConfig,
  fetcher?: TokenFetcher,
) {
  async function tokens(row: StoredConnection) {
    const owner = JSON.stringify([row.userId, row.sellerOpenId]);
    let saved = sellerTokenSchema.parse(
      await decryptTokens(row.encryptedTokens, config.encryptionKey, owner),
    );
    if (saved.open_id !== row.sellerOpenId)
      throw new IntegrationError("invalid_connection");
    if (saved.refresh_token_expire_in <= Date.now() / 1000)
      throw new IntegrationError("reauthorize_required");
    if (saved.access_token_expire_in <= Date.now() / 1000 + 60) {
      const lease = await repo.claimRefresh(row, new Date());
      if (!lease) {
        const latest = await repo.connection(row.userId, row.sellerOpenId);
        if (!latest || latest.accessExpiresAt.getTime() <= Date.now() + 60000)
          throw new IntegrationError("refresh_busy");
        saved = sellerTokenSchema.parse(
          await decryptTokens(
            latest.encryptedTokens,
            config.encryptionKey,
            owner,
          ),
        );
      } else {
        try {
          saved = await refreshSellerTokens(config, saved, fetcher);
          if (
            !(await repo.finishRefresh(lease, {
              encryptedTokens: await encryptTokens(
                saved,
                config.encryptionKey,
                owner,
              ),
              accessExpiresAt: new Date(saved.access_token_expire_in * 1000),
              refreshExpiresAt: new Date(saved.refresh_token_expire_in * 1000),
            }))
          )
            throw new IntegrationError("refresh_busy");
        } catch (error) {
          await repo.releaseRefresh(lease);
          if (error instanceof IntegrationError) throw error;
          throw new IntegrationError("refresh_failed");
        }
      }
    }
    return saved;
  }
  async function access(shop: StoredShop) {
    const row = await repo.connection(shop.userId, shop.sellerOpenId);
    if (!row) throw new IntegrationError("reauthorize_required");
    const saved = await tokens(row);
    if (!saved.granted_scopes?.includes(customerServiceScope))
      throw new IntegrationError("customer_service_scope_missing");
    const cipher = z
      .string()
      .min(1)
      .max(4096)
      .parse(
        await decryptTokens(
          shop.encryptedCipher,
          config.encryptionKey,
          JSON.stringify(["shop", shop.userId, shop.sellerOpenId, shop.shopId]),
        ),
      );
    return {
      client: createTikTokClient(config, saved.access_token, fetcher),
      cipher,
    };
  }
  return {
    tokens,
    access,
    async catalog(userId: string) {
      const connections = await repo.connections(userId);
      if (!connections.length)
        throw new IntegrationError("reauthorize_required");
      let customerServiceGranted = false;
      for (const row of connections) {
        const owner = JSON.stringify([row.userId, row.sellerOpenId]);
        const saved = sellerTokenSchema.parse(
          await decryptTokens(row.encryptedTokens, config.encryptionKey, owner),
        );
        if (!saved.granted_scopes?.includes("seller.authorization.info"))
          throw new IntegrationError("authorization_scope_missing");
        customerServiceGranted ||=
          saved.granted_scopes?.includes(customerServiceScope) ?? false;
      }
      return {
        customerServiceGranted,
        shops: (await repo.shops(userId)).map((s) => ({
          id: s.shopId,
          name: s.name,
          region: s.region,
        })),
      };
    },
    async sync(userId: string) {
      const connections = await repo.connections(userId);
      if (!connections.length)
        throw new IntegrationError("reauthorize_required");
      let customerServiceGranted = false;
      for (const row of connections) {
        const saved = await tokens(row);
        customerServiceGranted ||=
          saved.granted_scopes?.includes(customerServiceScope) ?? false;
        if (!saved.granted_scopes?.includes("seller.authorization.info"))
          throw new IntegrationError("authorization_scope_missing");
        const shops = await createTikTokClient(
          config,
          saved.access_token,
          fetcher,
        ).shops();
        await repo.syncShops(
          userId,
          row.sellerOpenId,
          await Promise.all(
            shops.map(async (shop) => ({
              userId,
              sellerOpenId: row.sellerOpenId,
              shopId: shop.id,
              name: shop.name,
              region: shop.region,
              encryptedCipher: await encryptTokens(
                shop.cipher,
                config.encryptionKey,
                JSON.stringify(["shop", userId, row.sellerOpenId, shop.id]),
              ),
            })),
          ),
        );
      }
      return {
        customerServiceGranted,
        shops: (await repo.shops(userId)).map((s) => ({
          id: s.shopId,
          name: s.name,
          region: s.region,
        })),
      };
    },
    async forShop(userId: string, shopId: string) {
      const shop = await repo.shop(userId, shopId);
      if (!shop) throw new IntegrationError("shop_not_found");
      return access(shop);
    },
  };
}
