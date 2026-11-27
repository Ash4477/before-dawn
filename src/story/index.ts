import type { ChapterDef } from "../core/director";
import type { ChapterId } from "../game/state";
import { act1 } from "./act1";
import { act2 } from "./act2";
import { act3, memory } from "./act3";
import { act4, finale, tower } from "./act4";
import { prologue } from "./prologue";

/** Every chapter, in story order. */
export const CHAPTER_DEFS: Record<ChapterId, ChapterDef> = { prologue, act1, act2, act3, memory, act4, tower, finale };
