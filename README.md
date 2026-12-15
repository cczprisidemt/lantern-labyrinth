# 提灯迷宫 · Lantern Labyrinth

**▶ [Play online](https://cczprisidemt.github.io/lantern-labyrinth/game/)** — runs in your browser, no install.

A lantern-lit maze game in vanilla JavaScript and Canvas — no dependencies, no build step. Collect 3 star fragments, take the key, and escape through the door before your lamp oil runs out.

![Play](screenshots/2-play.jpg)
![Dark](screenshots/3-dark.jpg)

## Play

Open `game/index.html` in any modern browser. `WASD`/arrows move, `H` shows a hint path, touch controls are supported on mobile.

## Highlights

- **Three modes**: a 12-level campaign (15×15 → 29×27, 12 themes), a daily maze, and an endless mode.
- **Lantern fog**: visibility shrinks as lamp oil drains; darkness is a resource, not just decoration.
- **Sentinel AI**: guards hunt you with BFS pathfinding; spike traps and coin-combo scoring raise the stakes.
- **Star-rated settlement** at the end of each level.

## License

MIT
