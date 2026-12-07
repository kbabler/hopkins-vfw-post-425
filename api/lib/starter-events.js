/** Dec 2026 samples previously shipped in public/js/app.js. Seed a missing store once. */
export const STARTER_EVENTS = [
  {
    title: 'Friday Night Meat Raffle & Live Music',
    date: '2026-12-04',
    time: '5:30 PM – 10:00 PM',
    category: 'Raffle & Food',
    description:
      'Join us every Friday evening for our popular Hopkins VFW Meat Raffle starting at 5:30 PM, followed by local live acoustic & classic rock music in the clubroom. Open to the public!',
  },
  {
    title: 'Taco Tuesday at the Post',
    date: '2026-12-08',
    time: '5:00 PM – 8:00 PM',
    category: 'Raffle & Food',
    description:
      'Build-your-own beef or chicken tacos, taco salads, and drink specials. Bring the family and support local veterans.',
  },
  {
    title: 'Monthly Post 425 & Auxiliary Meeting',
    date: '2026-12-10',
    time: '7:00 PM – 8:30 PM',
    category: 'Post Meeting',
    description:
      'Regular monthly business meeting for VFW Post 425 and VFW Auxiliary members. Please bring your current membership card.',
  },
  {
    title: 'Holiday Toy Drive & Community Chili Cook-Off',
    date: '2026-12-12',
    time: '1:00 PM – 5:00 PM',
    category: 'Community',
    description:
      'Bring a new unwrapped toy for local Hopkins families and taste-test chili entries from Post members. Prizes awarded at 4:00 PM!',
  },
  {
    title: 'Saturday Night Band: The Excelsior Cruisers',
    date: '2026-12-19',
    time: '8:00 PM – 11:30 PM',
    category: 'Live Music',
    description:
      'Live classic rock and country favorites in the main hall. No cover charge—everyone welcome!',
  },
];

export function buildSeedEvents(now = new Date().toISOString()) {
  return STARTER_EVENTS.map((event, index) => ({
    id: `evt_seed_${index + 1}`,
    title: event.title,
    date: event.date,
    time: event.time,
    category: event.category,
    description: event.description,
    source: 'seed',
    sequence: 0,
    status: 'CONFIRMED',
    timeZone: 'America/Chicago',
    createdAt: now,
    updatedAt: now,
    createdBy: 'seed',
  }));
}
