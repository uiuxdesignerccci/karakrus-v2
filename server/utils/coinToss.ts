import { randomInt } from "node:crypto";
import type { CoinFaces, Side } from "../../shared/types/game";

export const TOSS_DURATION = 4500;

export function tossCoins(): CoinFaces {
  return [
    randomInt(2) ? "kara" : "krus",
    randomInt(2) ? "kara" : "krus",
    randomInt(2) ? "kara" : "krus",
  ];
}

export function coinWinner(coins: CoinFaces): Side {
  return coins.filter((side) => side === "kara").length >= 2 ? "kara" : "krus";
}
