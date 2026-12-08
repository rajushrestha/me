# The Valley · raju.stha.me

My portfolio, as a small 3D game. Ride a scooter around a valley outside Kathmandu and visit the companies I run, the things I build, a podcast studio and the desk where I work with my AI agents. Pick up skill gems along the way.

**Live:** https://raju.stha.me

[![The Valley](public/og.jpg)](https://raju.stha.me)

Built with [Claude](https://claude.com/claude-code) (Fable 5.2), Vite, Svelte 5 and three.js. No 3D model files: every building, tree and person is made in code.

## Controls

| | Desktop | Touch |
| --- | --- | --- |
| Ride | WASD / arrow keys | Joystick |
| Go somewhere | Click the ground or a building | Tap |
| Move the map | Drag | Drag |
| Turn and tilt | Right-drag or Shift-drag | Two fingers |
| Zoom | Scroll | Pinch |
| Open a place | E or Enter | Tap the prompt |
| Map / skills | M / K | Buttons at the top |

There is also a plain text version: the **Read** button in the top bar.

## Run it

Needs Node 20.19+ and pnpm.

```sh
pnpm install
pnpm dev       # http://localhost:5173
pnpm build     # static site in dist/
pnpm check     # type check
```

All the copy (places, skills, links) lives in [`src/content.ts`](src/content.ts). The world is built in [`src/game/world.ts`](src/game/world.ts) and the controls, camera and rendering are in [`src/game/game.ts`](src/game/game.ts).

## Deploy

It is a static site, served by a Cloudflare Worker with static assets ([`wrangler.jsonc`](wrangler.jsonc)):

```sh
pnpm build && pnpm exec wrangler deploy
```

To use your own account, change `account_id`, `name` and the custom domain in `wrangler.jsonc`.

## Make your own with Claude

This site was built in a conversation with Claude Code. The prompt below puts everything from that conversation into one, so you can make your own version. Fill in the parts in `[brackets]`, then paste it into [Claude Code](https://claude.com/claude-code) in an empty folder.

```text
Build my portfolio as an interactive 3D explorer game, using Vite, Svelte 5, TypeScript and three.js (pnpm).

About me
- Name: [your name], based in [city, country]
- One-line intro: [what you do]
- Places in the world, one per company or project I run: [name, role, one-paragraph blurb, 3-4 bullet points, tech stack, link] for each
- Skills, grouped (frontend, backend, platform, AI, craft): [list], each with a short note on where I used it
- Links: [GitHub, website, X, ...]
Put all of this copy in one file, src/content.ts, so I can edit it without touching the 3D code.

The world
- A small valley: heightfield terrain from noise, mountains with snow around the edge, a home plaza in the middle, roads out to each place in a ring, and a ring road joining them.
- Each place is its own little scene built in code (no model files), themed to what it is, with a floating name label and a glowing marker. Make one a "Workshop" for unreleased work that only says "Working on 10+ projects, releasing soon" and shows no project names. Let me mark any place with a badge such as "Coming soon".
- A podcast studio where I am recording an episode: two armchairs, a guest, boom mics, cameras with blinking record lights, softbox lights and an ON AIR sign, all lightly animated.
- A workspace where I sit at my desk with AI agents working beside me, each a small desk robot with its name on the desk ([Claude Code, Codex, Grok, Antigravity]), a wall of scrolling code, and bits of work floating from their desks to mine.
- Skill gems scattered around the outer places, which I collect by riding through them.

Look
- Make it look realistic rather than flat low-poly: a physical sky with sun and environment lighting, soft shadows, ACES tone mapping, ambient occlusion and a little bloom, procedural textures for asphalt, paving and brick, instanced trees, rocks and flowers, and tens of thousands of grass tufts swaying in the wind in a shader.
- Keep it fast: instancing everywhere, and drop the post-processing and shadow quality on phones and weak GPUs.

Playing
- I ride a scooter. Camera-relative WASD / arrow keys on desktop, an on-screen joystick on touch. Simple circle collisions with buildings.
- The whole map is draggable with mouse and touch: dragging the ground pans the view, scroll or pinch zooms, right-drag or two fingers turns and tilts, with sensible limits on tilt so it never gets disorienting.
- Click or tap the ground or a building to auto-ride there, steering around obstacles. When I arrive at a place, open its panel.
- A small "FM" button on the left that rides me straight to the podcast studio.
- A minimap in the corner (tap to recenter), a map drawer for fast travel to any place, a skills drawer showing what I have collected, toasts for pickups, and progress saved in localStorage.
- When a panel is open, shift the 3D view so the place stays visible beside it, on phones too.
- An intro screen with my name and a "Ride into the valley" button, and a plain-text "Read" view with all the same content for people who just want to read.

Finish
- Title, description, Open Graph and Twitter tags, and a 1200x630 share image made from a screenshot of the valley with my name on it.
- Check it in a headless browser on desktop and phone sizes and fix anything that looks off before you call it done.
- Deploy to Cloudflare as a Worker with static assets on [your domain].
```

Expect to go a few rounds after the first build. Telling it what feels wrong (for example "tilting makes it hard to steer, add limits") works better than asking for everything again.

### The prompts I actually used

The site came from this sequence of prompts, in order:

1. Create interactive 3js 3d explorer game like portfolio site based on my skills, tasks I do and companies I run, you can get more about me from codex/chatgpt if needed. Make it in svelte or vite.
2. Make the whole map draggable, fully interactive with touch + mouse.
3. Weekend Nepal: add "coming soon".
4. Add House of Legends site: https://hol.com.np/
5. In the workshop, do not show project names yet; instead show "working on 10+ projects, releasing soon".
6. Can you make it more realistic than this poly design?
7. Now I can't drag up/down to see sky/ground.
8. Let's make a studio where I'm recording a podcast.
9. Now up/down dragging makes it very hard to navigate, we need to set limits.
10. For the podcast, show a little "FM" on the left side so that on click it drives there.
11. Now add a working space too, where Claude Code, Codex, Grok and Antigravity are working with me.
12. Create the repo, connect it to Cloudflare and publish it as raju.stha.me.
13. Add an OG image.
14. Update my SEO title and description.
