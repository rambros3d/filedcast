/**
 * LocalSend-style random room name generator.
 * Produces friendly, memorable, unique two-word names (e.g. "Cool Watermelon", "Hungry Potato")
 * so every new meeting has a distinct title even if the host does not customize it.
 */

const ADJECTIVES = [
  'Cool',
  'Hungry',
  'Sunny',
  'Clever',
  'Cozy',
  'Swift',
  'Gentle',
  'Bold',
  'Bright',
  'Calm',
  'Crisp',
  'Lucky',
  'Mighty',
  'Nimble',
  'Playful',
  'Quiet',
  'Snappy',
  'Breezy',
  'Golden',
  'Velvet',
  'Cosmic',
  'Silver',
  'Lively',
  'Mellow',
  'Brisk',
  'Jolly',
  'Plucky',
  'Witty',
  'Zesty',
  'Dapper',
  'Peppy',
  'Sparkly',
  'Bouncy',
  'Dreamy',
  'Fresh',
  'Steady',
  'Warm',
  'Fuzzy',
  'Kind',
  'Radiant',
  'Chill',
  'Keen',
  'Silly',
  'Cheery',
  'Vivid',
] as const;

const NOUNS = [
  'Watermelon',
  'Potato',
  'Mango',
  'Avocado',
  'Pineapple',
  'Blueberry',
  'Tangerine',
  'Croissant',
  'Pretzel',
  'Turnip',
  'Peach',
  'Kiwi',
  'Apricot',
  'Cantaloupe',
  'Coconut',
  'Nectarine',
  'Papaya',
  'Pumpkin',
  'Radish',
  'Walnut',
  'Biscuit',
  'Pancake',
  'Waffle',
  'Noodle',
  'Dumpling',
  'Muffin',
  'Bagel',
  'Pistachio',
  'Hazelnut',
  'Cinnamon',
  'Penguin',
  'Otter',
  'Alpaca',
  'Hedgehog',
  'Koala',
  'Dolphin',
  'Falcon',
  'Badger',
  'Puffin',
  'Squirrel',
  'Capybara',
  'Raccoon',
  'Flamingo',
  'Narwhal',
  'Panda',
] as const;

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function generateFunRoomName(exclude?: string): string {
  const normalizedExclude = exclude?.trim().toLowerCase();
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = `${pickRandom(ADJECTIVES)} ${pickRandom(NOUNS)}`;
    if (!normalizedExclude || candidate.toLowerCase() !== normalizedExclude) {
      return candidate;
    }
  }
  return `${pickRandom(ADJECTIVES)} ${pickRandom(NOUNS)}`;
}
