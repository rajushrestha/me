// Everything the site says lives in this file. Edit freely: the world rebuilds
// itself from `landmarks` (positions included) and `skills`.

export interface Link {
  label: string;
  url: string;
}

export interface Item {
  name: string;
  text: string;
  url?: string;
}

export interface Landmark {
  id: string;
  /** Short name shown on the floating sign and the map. */
  name: string;
  /** Small line above the title in the panel. */
  kicker: string;
  title: string;
  /** Optional status tag shown beside the name, such as "Coming soon". */
  badge?: string;
  blurb: string;
  points?: string[];
  items?: Item[];
  stack?: string[];
  links?: Link[];
  /** World position [x, z]. North is -z, the camera looks north. */
  pos: [number, number];
  /** Footprint radius. The scooter cannot ride inside it. */
  r: number;
  /** Rotation of the building around its vertical axis, in radians. */
  rot: number;
  color: string;
}

export const profile = {
  name: 'Raju Shrestha',
  tagline: 'I build companies in Kathmandu: software, payments, market tools and a media studio.',
  location: 'Kathmandu, Nepal',
  // Leave empty to hide the email button.
  email: '',
  links: [
    { label: 'GitHub', url: 'https://github.com/rajushrestha' },
    { label: 'Lunover', url: 'https://lunover.com' },
  ] as Link[],
};

export const landmarks: Landmark[] = [
  {
    id: 'home',
    name: 'Home base',
    kicker: 'Start here · Kathmandu',
    title: 'Raju Shrestha',
    blurb:
      'Founder and engineer. I started Lunover in 2016 and have been building products and the teams behind them from Kathmandu ever since. Today my week is split between shipping software, AI research and a production studio in Thamel.',
    points: [
      'Founder of Lunover, House of Legends and Rupay',
      'Co-builder of Nepse Edge, where I own the engineering',
      'Still hands-on: I write, review and deploy most of what ships',
    ],
    links: profile.links,
    pos: [0, 0],
    r: 8,
    rot: 0,
    color: '#e4472b',
  },
  {
    id: 'lunover',
    name: 'Lunover',
    kicker: 'Software and AI studio · Founder · since 2016',
    title: 'Lunover',
    blurb:
      'My first company. It began as a managed-team business, placing Nepal-based engineers inside product teams abroad, including a long partnership with a Swedish agency. It is now focused on AI services and research, and it is where most of the products in this valley were born.',
    points: [
      'Managed engineering teams for clients in Europe',
      'Custom product builds, from first schema to production',
      'AI services and applied research',
      'The studio behind Arkoevent, Prebook, Foomenu, Monal and more',
    ],
    stack: ['TypeScript', 'Next.js', 'Cloudflare', 'Postgres', 'WordPress'],
    links: [{ label: 'lunover.com', url: 'https://lunover.com' }],
    pos: [55, -48],
    r: 9,
    rot: -0.55,
    color: '#ffd98a',
  },
  {
    id: 'nepse',
    name: 'Nepse Edge',
    kicker: 'Nepal stock market · Co-founder, engineering',
    title: 'Nepse Edge',
    blurb:
      'A home for Nepal investors and traders: portfolios, transaction records, a trading journal, market data and analysis in one place. My co-founder brings the trading knowledge. I build everything else.',
    points: [
      'Portfolio tracking with average cost and dividend-aware profit and loss',
      'Manual backtesting with chart replay',
      'Live market data fanned out over SSE from Cloudflare Durable Objects',
      'Corporate actions handled carefully: mergers, bonus and rights shares',
      'A browser extension and an admin app alongside the main product',
    ],
    stack: ['TanStack Start', 'Bun', 'Postgres', 'Drizzle', 'Upstash Redis', 'Cloudflare Workers'],
    links: [{ label: 'nepseedge.com', url: 'https://nepseedge.com' }],
    pos: [74, 8],
    r: 9.5,
    rot: -0.9,
    color: '#3ecf8e',
  },
  {
    id: 'rupay',
    name: 'Rupay',
    kicker: 'Payments · Founder',
    title: 'Rupay',
    blurb:
      'A developer-first checkout for Nepal. Create a checkout session the way you would with Stripe, and Rupay hosts a page that takes cards and local payment rails.',
    points: [
      'Hosted checkout with merchant branding and custom domains',
      'Payment links that carry both NPR and USD prices',
      'Separate staging and live environments for every organisation',
      'Signed webhooks, so other products (Fundyatra is one) can build on it',
    ],
    stack: ['Next.js', 'Stripe Billing', 'Postgres', 'Railway'],
    links: [{ label: 'rupay.dev', url: 'https://rupay.dev' }],
    pos: [46, 58],
    r: 8.5,
    rot: -0.4,
    color: '#f5a623',
  },
  {
    id: 'ai',
    name: 'AI Lab',
    kicker: 'Research and agents',
    title: 'AI Lab',
    blurb:
      'Where Lunover is heading. Part research, part tools I wanted for myself, and a lot of work with coding agents.',
    items: [
      { name: 'Nepali text-to-speech', text: 'Datasets and multi-speaker voice models for Nepali.' },
      { name: 'Monal', text: 'A chat app that puts many AI models behind one interface.' },
      {
        name: 'Intern',
        text: 'A local studio that researches topics in a real browser, writes the posts, renders the artwork and checks it against a brand guide.',
      },
      { name: 'RunMany AI', text: 'Experiments in running many agents side by side.' },
    ],
    points: ['I run Claude Code and Codex daily as part of the engineering team'],
    stack: ['Claude', 'Python', 'TTS models', 'Convex', 'Next.js'],
    pos: [-8, 76],
    r: 8.5,
    rot: 0,
    color: '#7fe0d0',
  },
  {
    id: 'lab',
    name: 'Workshop',
    kicker: 'Products in the works',
    title: 'The Workshop',
    badge: 'Releasing soon',
    blurb:
      'Working on 10+ projects, releasing soon. Every crate out front is one of them. Names stay under wraps until they ship.',
    pos: [-58, 48],
    r: 10,
    rot: 0.5,
    color: '#4fb3bf',
  },
  {
    id: 'hol',
    name: 'House of Legends',
    kicker: 'Media production · Founder · Thamel',
    title: 'House of Legends',
    blurb:
      'A production studio in Thamel for creators, businesses and institutions. We record podcasts, shoot video, make branded content and run our own shows.',
    points: [
      'Podcast studio with multi-camera 4K recording',
      'Post-production: edits, shorts, teasers, thumbnails and subtitles',
      'THL Music, our music channel',
      'FUGG (Football Unfiltered Guff Gaff), a live football talk show',
      'Shot on Sony FX3 and A7 IV',
    ],
    links: [{ label: 'hol.com.np', url: 'https://hol.com.np/' }],
    pos: [-74, -6],
    r: 9.5,
    rot: 0.9,
    color: '#ff5a4a',
  },
  {
    id: 'podcast',
    name: 'Podcast studio',
    kicker: 'On air · Host',
    title: 'The podcast',
    blurb:
      'This is me behind the mic. I sit down with founders, traders, creators and builders to talk about what it really takes to make things in Nepal. Recorded at House of Legends.',
    points: [
      'Long-form conversations, one guest at a time',
      'Shot multi-camera in 4K, with clean studio sound',
      'I host, and the House of Legends team produces and edits',
    ],
    links: [{ label: 'hol.com.np', url: 'https://hol.com.np/' }],
    pos: [-29, -13],
    r: 7.5,
    rot: 0.45,
    color: '#ff8fb1',
  },
  {
    id: 'workspace',
    name: 'Workspace',
    kicker: 'Where the work happens · Me and my agents',
    title: 'The workspace',
    blurb:
      'My desk, and the team around it. Most days I work alongside a handful of AI agents. I set the direction and make the calls; they draft, dig and check; I review everything before it ships.',
    items: [
      { name: 'Claude Code', text: 'Builds features end to end and reviews changes with me.' },
      { name: 'Codex', text: 'Implementation, diagnosis and checking what is live in production.' },
      { name: 'Grok', text: 'Research and a fast second opinion.' },
      { name: 'Antigravity', text: 'Agent-driven coding inside the editor.' },
    ],
    points: ['Several agents in parallel, each on its own task', 'Nothing merges without my review'],
    pos: [27, 15],
    r: 8,
    rot: -0.45,
    color: '#8ad4ff',
  },
  {
    id: 'quests',
    name: 'Quest board',
    kicker: 'What a week looks like',
    title: 'Daily quests',
    blurb: 'The jobs I actually do, pinned where I can see them.',
    points: [
      'Design the architecture, then build it: data model, API, interface',
      'Run releases on Cloudflare and Railway, and check the live result myself',
      'Direct coding agents and review what they produce',
      'Turn messy domain rules into software: market data, tax invoices, payments',
      'Produce shows: plan the format, run the recording, sign off the edit',
      'Write proposals, price the work and talk to partners',
      'Hire, mentor and keep teams moving',
    ],
    pos: [-50, -52],
    r: 6.5,
    rot: 0.6,
    color: '#f2c230',
  },
  {
    id: 'weekend',
    name: 'Weekend Nepal',
    kicker: 'Travel · Product and build',
    title: 'Weekend Nepal',
    badge: 'Coming soon',
    blurb:
      'A travel company in Thamel. It started as a way to discover places to stay, eat and wander around Nepal, and grew into Travel Nepal AI, a trip planner that only knows Nepal and knows it well.',
    points: [
      'Destination, stay and activity discovery',
      'AI itinerary planning for trips inside Nepal',
      'I work on the product plan and the build',
    ],
    pos: [0, -72],
    r: 9.5,
    rot: 0,
    color: '#f08a24',
  },
];

export const skillGroups = {
  frontend: { name: 'Frontend', color: '#ff7a59' },
  backend: { name: 'Backend', color: '#5cc8ff' },
  platform: { name: 'Platform', color: '#b693ff' },
  ai: { name: 'AI', color: '#7fe0d0' },
  craft: { name: 'Business and media', color: '#f5c542' },
} as const;

export type SkillGroup = keyof typeof skillGroups;

export interface Skill {
  id: string;
  name: string;
  group: SkillGroup;
  note: string;
}

export const skills: Skill[] = [
  { id: 'ts', name: 'TypeScript', group: 'frontend', note: 'The default language across every product.' },
  { id: 'react', name: 'React', group: 'frontend', note: 'Web apps, admin tools and component libraries.' },
  { id: 'next', name: 'Next.js', group: 'frontend', note: 'Rupay, Monal, JustInvoice and most Lunover builds.' },
  { id: 'tanstack', name: 'TanStack Start', group: 'frontend', note: 'The Nepse Edge web app.' },
  { id: 'svelte', name: 'Svelte', group: 'frontend', note: 'The Recipe dashboard, and this valley.' },
  { id: 'tailwind', name: 'Tailwind CSS', group: 'frontend', note: 'Styling for nearly everything I ship.' },
  { id: 'bun', name: 'Bun and Node', group: 'backend', note: 'APIs, workers and scripts.' },
  { id: 'go', name: 'Go', group: 'backend', note: 'The Recipe secrets server.' },
  { id: 'postgres', name: 'PostgreSQL', group: 'backend', note: 'System of record, usually with Drizzle.' },
  { id: 'redis', name: 'Redis', group: 'backend', note: 'Hot market caches, rate limits and events.' },
  { id: 'payments', name: 'Payments', group: 'backend', note: 'Stripe Billing plus Nepal payment rails.' },
  { id: 'cloudflare', name: 'Cloudflare Workers', group: 'platform', note: 'Workers, Durable Objects and Hyperdrive.' },
  { id: 'realtime', name: 'Realtime systems', group: 'platform', note: 'SSE fan-out and WebSocket services.' },
  { id: 'mobile', name: 'React Native', group: 'platform', note: 'Expo apps for iOS and Android.' },
  { id: 'wordpress', name: 'WordPress', group: 'platform', note: 'Years of client sites and custom themes.' },
  { id: 'agents', name: 'AI agents', group: 'ai', note: 'Agentic coding and research pipelines.' },
  { id: 'speech', name: 'Speech AI', group: 'ai', note: 'Nepali text-to-speech models and data.' },
  { id: 'video', name: 'Video production', group: 'craft', note: 'Multi-camera shoots and post-production.' },
  { id: 'podcast', name: 'Podcasting', group: 'craft', note: 'Formats, recording and publishing.' },
  { id: 'teams', name: 'Team building', group: 'craft', note: 'Hiring, mentoring and running delivery teams.' },
];
