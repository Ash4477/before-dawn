import "./styles.css";
import { Engine } from "./core/engine";
import { CHAPTER_DEFS } from "./story";

function start(): void {
  const canvas = document.querySelector<HTMLCanvasElement>("#game");
  const overlay = document.querySelector<HTMLElement>("#overlay");
  if (!canvas || !overlay) throw new Error("Missing #game canvas or #overlay");
  try {
    const engine = new Engine(canvas, overlay, CHAPTER_DEFS);
    // Handy in the browser console while building: beforeDawn.state.setDoubt(60)
    (window as unknown as { beforeDawn: Engine }).beforeDawn = engine;
  } catch (error) {
    console.error(error);
    overlay.innerHTML = `<div class="fatal"><h1>BEFORE DAWN</h1><p>This browser can't run the game (WebGL may be turned off). Try the latest Chrome, Edge, Firefox or Safari.</p></div>`;
  }
}

start();
