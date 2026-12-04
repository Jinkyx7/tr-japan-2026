// Transcribed from the supplied itinerary screenshot. Unspecified details stay open.
export const stays = {
  tsukiji: {
    name: "Mitsui Garden Hotel Tsukiji",
    dates: "03–05 DEC",
    nights: "2 nights · Tsukiji",
    checkIn: "2026-12-03",
    checkOut: "2026-12-05",
    area: "Tsukiji",
    note: "",
    number: "01",
  },
  edition: {
    name: "The Tokyo EDITION",
    dates: "FROM 05 DEC",
    nights: "05–07 December · Tokyo",
    checkIn: "2026-12-05",
    checkOut: "",
    area: "Tokyo",
    note: "EDITION property and check-out date to confirm.",
    number: "02",
    uncertain: true,
  },
};

export const days = [
  {
    id: "dec-03", date: "2026-12-03", number: "03", weekday: "Thursday", label: "Arrival · Ginza", area: "Tokyo", stay: "tsukiji",
    flight: { number: "NZ99", airline: "Air New Zealand", from: "Auckland", fromCode: "AKL", departure: "10:05", to: "Tokyo Narita", toCode: "NRT", arrival: "17:00" },
    items: [
      { time: "17:00", title: "Arrive at Narita", note: "NZ99 · Tokyo Narita Airport.", query: "Narita International Airport Japan" },
      { time: "Time TBD", title: "Ramen", note: "Restaurant to decide." },
      { time: "21:30", title: "Dinner · Ushigoro S. Ginza", note: "Yakiniku.", query: "Ushigoro S Ginza Tokyo" },
    ],
  },
  {
    id: "dec-04", date: "2026-12-04", number: "04", weekday: "Friday", label: "Wedding · Yokohama", area: "Yokohama → Tokyo", stay: "tsukiji",
    items: [
      {
        time: "14:30", title: "Wedding · NEEDS Shin-Yokohama",
        note: "NEEDS新横浜 · 新横浜3-7-15",
        query: "NEEDS新横浜, 3-7-15 Shinyokohama, Yokohama",
        mapUrl: "https://www.google.com/maps/place/NEEDS%E6%96%B0%E6%A8%AA%E6%B5%9C(%E6%97%A7+%E3%82%A2%E3%82%AF%E3%82%A2%E3%83%86%E3%83%A9%E3%82%B9%E8%BF%8E%E8%B3%93%E9%A4%A8+%E6%96%B0%E6%A8%AA%E6%B5%9C)/@35.5097953,139.6177748,17z/data=!3m1!4b1!4m6!3m5!1s0x60185ed0fac8500d:0x45dfec8911cff3d9!8m2!3d35.5097953!4d139.6177748!16s%2Fg%2F1tq6dgj_",
      },
      { time: "16:30", title: "Wedding dinner", note: "" },
      { time: "18:00", title: "Back to the hotel", note: "Wedding ends. Return to the hotel to change.", query: "Mitsui Garden Hotel Tsukiji Tokyo" },
      { time: "20:00", title: "Afterparty · Roppongi", note: "One hotel / Spotted Stone · Venue to confirm.", query: "Spotted Stone Roppongi Tokyo", uncertain: true },
    ],
  },
  {
    id: "dec-05", date: "2026-12-05", number: "05", weekday: "Saturday", label: "Tsukiji · Azabudai", area: "Tokyo", stay: "edition",
    note: "David arrives today.",
    items: [
      { time: "Morning", title: "Seafood breakfast · Tsukiji Market", note: "Shop for a knife and snacks.", query: "Tsukiji Outer Market Tokyo" },
      { time: "Time TBD", title: "Check in · The Tokyo EDITION", note: "Relax at the hotel. Property to confirm.", query: "The Tokyo EDITION Tokyo", uncertain: true },
      { time: "Time TBD", title: "Explore Azabudai Hills", note: "", query: "Azabudai Hills Tokyo" },
      { time: "20:45", title: "Dinner · Yoroniku", note: "Yakiniku omakase · Azabudai Hills.", query: "Azabudai Hills Yoroniku Tokyo" },
    ],
  },
  {
    id: "dec-06", date: "2026-12-06", number: "06", weekday: "Sunday", label: "Card shopping", area: "Tokyo · Akihabara", stay: "edition",
    items: [
      { time: "All day", title: "Card shopping · Akihabara", note: "", query: "trading card shops Akihabara Tokyo" },
    ],
  },
  {
    id: "dec-07", date: "2026-12-07", number: "07", weekday: "Monday", label: "Yining’s birthday", area: "Tokyo", stay: "edition",
    items: [
      { time: "All day", title: "Yining’s birthday", note: "Plans to decide." },
    ],
  },
];

const legacyHotelSearches = {
  tsukiji: 'Mitsui Garden Hotel Tsukiji Tokyo',
  edition: 'The Tokyo EDITION Tokyo',
};

export const demoStays = {
  'demo-asakusa': {
    name: 'Asakusa stay (sample)', checkIn: '2026-12-08', checkOut: '2026-12-11', area: 'Asakusa',
    note: 'Sample hotel for testing the stay overview.', query: 'Asakusa Tokyo',
  },
  'demo-ueno': {
    name: 'Ueno stay (sample)', checkIn: '2026-12-11', checkOut: '2026-12-14', area: 'Ueno',
    note: 'Sample hotel for testing the stay overview.', query: 'Ueno Tokyo',
  },
  'demo-shinjuku': {
    name: 'Shinjuku stay (sample)', checkIn: '2027-01-02', checkOut: '2027-01-05', area: 'Shinjuku',
    note: 'Sample hotel for testing a stay in January.', query: 'Shinjuku Tokyo',
  },
};

export const initialItinerary = {
  revision: 0,
  updatedAt: null,
  days: days.map(day => ({
    ...day,
    items: day.items.map((item, index) => ({ ...item, id: day.id + '-' + index })),
  })),
  stays,
  hotelSearchUsesName: true,
};

export function migratePreviewSnapshot(snapshot) {
  for (const [id, seed] of Object.entries(stays)) {
    const stay = snapshot.stays[id];
    if (!stay) continue;
    if (!snapshot.hotelSearchUsesName && stay.query === legacyHotelSearches[id]) stay.query = '';
    if (stay.dates === seed.dates) {
      if (!Object.hasOwn(stay, 'checkIn')) stay.checkIn = seed.checkIn;
      if (!Object.hasOwn(stay, 'checkOut')) stay.checkOut = seed.checkOut;
    }
  }
  snapshot.hotelSearchUsesName = true;
  return snapshot;
}
