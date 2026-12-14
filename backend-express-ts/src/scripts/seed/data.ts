// Static content for the demo seed (see ./index.ts). Everything here is made up for
// testing: the people do not exist and every email uses the reserved example.com domain.

/** Swap these if the placeholder hosts are ever blocked. */
export const photoUrl = (key: string, w: number, h: number) => `https://picsum.photos/seed/${key}/${w}/${h}`;
export const avatarUrl = (key: string) => `https://i.pravatar.cc/400?u=${encodeURIComponent(key)}`;
export const AUDIO_URLS = [1, 2, 3, 4, 5, 6, 7, 8].map(
  (n) => `https://www.soundhelix.com/examples/mp3/SoundHelix-Song-${n}.mp3`,
);

/** Password of every demo user. */
export const DEMO_PASSWORD = "Dawenha123!";

export interface SeedPlace {
  slug: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  area: string;
  tz?: string;
}

export const PLACES: SeedPlace[] = [
  { slug: "cairo-tower", name: "Cairo Tower", address: "Zamalek, Cairo", lat: 30.0459, lng: 31.2243, area: "Zamalek" },
  { slug: "al-azhar-park", name: "Al-Azhar Park", address: "Salah Salem St, El-Darb El-Ahmar, Cairo", lat: 30.0406, lng: 31.2643, area: "Islamic Cairo" },
  { slug: "khan-el-khalili", name: "Khan el-Khalili", address: "El-Gamaleya, Cairo", lat: 30.0477, lng: 31.2623, area: "Islamic Cairo" },
  { slug: "el-fishawy", name: "El Fishawy Café", address: "Khan el-Khalili, El-Gamaleya, Cairo", lat: 30.0475, lng: 31.2621, area: "Islamic Cairo" },
  { slug: "giza-pyramids", name: "Pyramids of Giza", address: "Al Haram, Giza", lat: 29.9792, lng: 31.1342, area: "Giza" },
  { slug: "grand-egyptian-museum", name: "Grand Egyptian Museum", address: "Alexandria Desert Rd, Giza", lat: 29.9946, lng: 31.1196, area: "Giza" },
  { slug: "egyptian-museum", name: "Egyptian Museum", address: "Tahrir Square, Downtown Cairo", lat: 30.0478, lng: 31.2336, area: "Downtown Cairo" },
  { slug: "abou-tarek", name: "Koshary Abou Tarek", address: "16 Champollion St, Downtown Cairo", lat: 30.0503, lng: 31.2394, area: "Downtown Cairo" },
  { slug: "maadi-corniche", name: "Maadi Corniche", address: "Corniche El Nil, Maadi, Cairo", lat: 29.9602, lng: 31.249, area: "Maadi" },
  { slug: "wadi-degla", name: "Wadi Degla Protectorate", address: "Maadi, Cairo", lat: 29.9567, lng: 31.33, area: "Maadi" },
  { slug: "cairo-university", name: "Cairo University", address: "Giza Square, Giza", lat: 30.0276, lng: 31.2101, area: "Giza" },
  { slug: "auc-new-cairo", name: "American University in Cairo", address: "AUC Avenue, New Cairo", lat: 30.0194, lng: 31.5006, area: "New Cairo" },
  { slug: "cairo-festival-city", name: "Cairo Festival City Mall", address: "Ring Road, New Cairo", lat: 30.0285, lng: 31.4085, area: "New Cairo" },
  { slug: "diwan-zamalek", name: "Diwan Bookstore", address: "159 26th of July St, Zamalek, Cairo", lat: 30.0617, lng: 31.22, area: "Zamalek" },
  { slug: "el-sawy", name: "El Sawy Culturewheel", address: "26th of July St, Zamalek, Cairo", lat: 30.0595, lng: 31.224, area: "Zamalek" },
  { slug: "hanging-church", name: "The Hanging Church", address: "Coptic Cairo, Old Cairo", lat: 30.0053, lng: 31.2302, area: "Old Cairo" },
  { slug: "stanley-bridge", name: "Stanley Bridge", address: "El-Gaish Rd, Stanley, Alexandria", lat: 31.2349, lng: 29.9496, area: "Alexandria" },
  { slug: "bibliotheca", name: "Bibliotheca Alexandrina", address: "El Shatby, Alexandria", lat: 31.2089, lng: 29.9092, area: "Alexandria" },
  { slug: "qaitbay", name: "Citadel of Qaitbay", address: "Al Anfoushi, Alexandria", lat: 31.214, lng: 29.8856, area: "Alexandria" },
  { slug: "montaza", name: "Montaza Palace Gardens", address: "El Montaza, Alexandria", lat: 31.2885, lng: 30.0158, area: "Alexandria" },
  { slug: "marassi", name: "Marassi Marina", address: "Sidi Abdel Rahman, North Coast", lat: 30.9726, lng: 28.7766, area: "North Coast" },
  { slug: "ageeba", name: "Ageeba Beach", address: "Marsa Matrouh", lat: 31.396, lng: 27.065, area: "North Coast" },
  { slug: "blue-hole", name: "Blue Hole", address: "North of Dahab, South Sinai", lat: 28.5722, lng: 34.5372, area: "Red Sea" },
  { slug: "dahab-lighthouse", name: "Dahab Lighthouse", address: "Masbat, Dahab, South Sinai", lat: 28.4995, lng: 34.517, area: "Red Sea" },
  { slug: "mount-sinai", name: "Mount Sinai", address: "Saint Catherine, South Sinai", lat: 28.5394, lng: 33.975, area: "Sinai" },
  { slug: "el-gouna", name: "El Gouna Downtown", address: "El Gouna, Red Sea", lat: 27.3946, lng: 33.6782, area: "Red Sea" },
  { slug: "ras-mohammed", name: "Ras Mohammed National Park", address: "South Sinai", lat: 27.7333, lng: 34.25, area: "Red Sea" },
  { slug: "karnak", name: "Karnak Temple", address: "Karnak, Luxor", lat: 25.7188, lng: 32.6573, area: "Luxor" },
  { slug: "luxor-west-bank", name: "Luxor West Bank", address: "Al Bairat, Luxor", lat: 25.7333, lng: 32.6, area: "Luxor" },
  { slug: "philae", name: "Philae Temple", address: "Agilkia Island, Aswan", lat: 24.0255, lng: 32.8844, area: "Aswan" },
  { slug: "gharb-soheil", name: "Gharb Soheil Nubian Village", address: "West Bank, Aswan", lat: 24.0583, lng: 32.87, area: "Aswan" },
  { slug: "siwa", name: "Cleopatra's Spring", address: "Siwa Oasis, Matrouh", lat: 29.1972, lng: 25.5389, area: "Siwa" },
  { slug: "tunis-village", name: "Tunis Village", address: "Youssef El Seddik, Fayoum", lat: 29.4106, lng: 30.42, area: "Fayoum" },
  { slug: "galata-tower", name: "Galata Tower", address: "Bereketzade, Beyoğlu, Istanbul", lat: 41.0256, lng: 28.9742, area: "Istanbul", tz: "Europe/Istanbul" },
  { slug: "petra", name: "Petra Treasury", address: "Wadi Musa, Jordan", lat: 30.3222, lng: 35.4519, area: "Jordan", tz: "Asia/Amman" },
];

export interface SeedUser {
  username: string;
  displayName: string;
  bio: string;
  gender: "f" | "m";
  status?: "active" | "disabled";
  unverified?: boolean;
}

export const DEMO_USERS: SeedUser[] = [
  { username: "nour.elsayed", displayName: "Nour El-Sayed", gender: "f", bio: "Architecture student. I keep every ticket stub and now I keep them here too." },
  { username: "omar.khaled", displayName: "Omar Khaled", gender: "m", bio: "Diver, bad cook, good friend. Dahab whenever I can." },
  { username: "salma.fathy", displayName: "Salma Fathy", gender: "f", bio: "Collecting sunsets from Alexandria to Aswan." },
  { username: "youssef.mansour", displayName: "Youssef Mansour", gender: "m", bio: "Software engineer by day, amateur photographer by weekend." },
  { username: "mariam.adel", displayName: "Mariam Adel", gender: "f", bio: "Family first. Mum of a very loud toddler." },
  { username: "karim.hassan", displayName: "Karim Hassan", gender: "m", bio: "Football on Fridays, koshary on Saturdays." },
  { username: "hana.mostafa", displayName: "Hana Mostafa", gender: "f", bio: "Med student who still finds time for road trips." },
  { username: "ziad.farouk", displayName: "Ziad Farouk", gender: "m", bio: "Just joined, still figuring this out.", unverified: true },
  { username: "laila.ibrahim", displayName: "Laila Ibrahim", gender: "f", bio: "Account paused for now.", status: "disabled" },
];

export const TAGS: { name: string; color: string }[] = [
  { name: "Family", color: "#E57373" },
  { name: "Friends", color: "#64B5F6" },
  { name: "Travel", color: "#4DB6AC" },
  { name: "Beach", color: "#4FC3F7" },
  { name: "Food", color: "#FFB74D" },
  { name: "Birthday", color: "#F06292" },
  { name: "University", color: "#9575CD" },
  { name: "Nature", color: "#81C784" },
  { name: "History", color: "#A1887F" },
  { name: "Music", color: "#BA68C8" },
  { name: "Firsts", color: "#FFD54F" },
  { name: "Ramadan", color: "#7986CB" },
];

export interface Story {
  title: string;
  description: string;
  place: string;
  tags: string[];
  song?: string;
  time?: string;
  captions?: string[];
  /** Month (1-12) the story usually happens in, to keep seasons believable. */
  month?: number;
}

export const STORIES: Story[] = [
  { title: "Sunset from the top of Cairo Tower", place: "cairo-tower", tags: ["Friends"], time: "17:20", song: "Tamally Maak - Amr Diab",
    description: "We got there twenty minutes before sunset and the queue for the lift was longer than the sunset itself. Worth it. The whole city turned orange and you could see the pyramids if you squinted.",
    captions: ["The Nile from 187 metres", "Everyone pretending not to be scared of the edge"] },
  { title: "Koshary marathon downtown", place: "abou-tarek", tags: ["Food", "Friends"], time: "14:05",
    description: "Three floors, one table, four bowls each. Karim claimed he could finish a large with extra daqqa. He could not.",
    captions: ["Before", "After (no survivors)"] },
  { title: "Mint tea at El Fishawy", place: "el-fishawy", tags: ["Friends", "Food"], time: "23:40", month: 3,
    description: "Mirrors everywhere, a man selling tissues every two minutes, and the best mint tea in Cairo. We stayed until two in the morning talking about what we want to do after graduation." },
  { title: "Getting lost in Khan el-Khalili", place: "khan-el-khalili", tags: ["Friends", "History"], time: "19:30",
    description: "We went in to buy one lantern and came out three hours later with a lantern, two scarves, a backgammon set and no idea how we got out.",
    captions: ["The lantern shop", "Bargaining champion of the year"] },
  { title: "First time inside the Grand Egyptian Museum", place: "grand-egyptian-museum", tags: ["History", "Firsts"], time: "11:15",
    description: "The grand staircase is unreal. Stood in front of Ramses II for a good ten minutes. We only saw maybe a third of it, so this is definitely a two-visit place." },
  { title: "Camel ride at the pyramids", place: "giza-pyramids", tags: ["Family", "History"], time: "08:30", month: 1,
    description: "Took my cousins from abroad. My uncle negotiated for twenty minutes and we still paid double. The view from the panorama point made everyone forget about it.",
    captions: ["Panorama point", "The camel's name was Michael Jackson, apparently"] },
  { title: "Picnic in Al-Azhar Park", place: "al-azhar-park", tags: ["Family", "Nature"], time: "16:00", month: 4,
    description: "Sham El-Nessim with the whole family. Feseekh for the brave, sandwiches for the rest of us. The kids rolled down the hill until they were green." },
  { title: "Graduation day", place: "cairo-university", tags: ["University", "Family", "Firsts"], time: "10:00", month: 7, song: "Here Comes the Sun - The Beatles",
    description: "Five years of studying and it all came down to walking across a stage for eight seconds. Mum cried, dad pretended he didn't. Threw the cap and never found it again.",
    captions: ["With the whole batch", "Mum and dad", "The cap, moments before it was lost forever"] },
  { title: "Last exam, first breath", place: "auc-new-cairo", tags: ["University"], time: "13:30", month: 6,
    description: "Walked out of the last final of the year and just sat on the grass for an hour doing nothing. Best hour of the semester." },
  { title: "Book haul at Diwan", place: "diwan-zamalek", tags: ["Firsts"], time: "18:45",
    description: "Said I was only going in to look. Left with four novels and a notebook I will be too scared to write in because it is too nice." },
  { title: "Cairokee live at El Sawy", place: "el-sawy", tags: ["Music", "Friends"], time: "21:00", song: "Ya El Midan - Cairokee",
    description: "The whole crowd sang every word. Lost my voice by the third song. Ears still ringing the next morning and I would do it again tonight.",
    captions: ["Somewhere in the crowd", "Encore"] },
  { title: "Felucca ride on the Nile", place: "maadi-corniche", tags: ["Friends"], time: "18:10", song: "Nour El Ein - Amr Diab",
    description: "An hour on a felucca with a speaker, a bag of termes and too many people. The captain let Hana steer for a minute and we nearly hit a dock." },
  { title: "Morning hike in Wadi Degla", place: "wadi-degla", tags: ["Nature", "Friends"], time: "06:45", month: 11,
    description: "Left the house at 6 am, which is a personal record. The canyon is so quiet you forget you are twenty minutes from Maadi." },
  { title: "Christmas Eve at the Hanging Church", place: "hanging-church", tags: ["History"], time: "20:00", month: 1,
    description: "Candles everywhere and the choir echoing off the old wooden roof. Walked around Coptic Cairo afterwards while it was still quiet." },
  { title: "Winter walk on Stanley Bridge", place: "stanley-bridge", tags: ["Travel", "Beach"], time: "16:30", month: 12, song: "Kifak Inta - Fairuz",
    description: "Alexandria in winter is a different city. Grey sea, huge waves crashing on the rocks, and hot sahlab from a cart. Nobody else was on the corniche.",
    captions: ["The waves were higher than the railing", "Sahlab break"] },
  { title: "Afternoon at the Bibliotheca", place: "bibliotheca", tags: ["History", "University"], time: "13:00",
    description: "Came for a research paper, stayed for the view of the reading hall. That roof looks like a sundial from the inside." },
  { title: "Fish lunch next to Qaitbay", place: "qaitbay", tags: ["Food", "Family", "Travel"], time: "15:15", month: 8,
    description: "You pick your fish from the ice, they grill it, and you eat it watching the fishing boats come in. My grandfather told the same story about the citadel he tells every summer.",
    captions: ["Choosing lunch", "Grandpa's favourite spot"] },
  { title: "Montaza gardens with the kids", place: "montaza", tags: ["Family", "Nature"], time: "10:30", month: 8,
    description: "Spent the whole morning chasing my son between the palm trees. He fell asleep in the car before we even left the gate." },
  { title: "Sahel summer, week one", place: "marassi", tags: ["Beach", "Friends"], time: "19:00", month: 7, song: "Wala Ala Baloh - Amr Diab",
    description: "The first week of summer always feels endless. Beach all day, marina at night, and somebody's car battery dying every single evening.",
    captions: ["The water was perfect", "Marina at night", "Car battery situation, day 3"] },
  { title: "Ageeba beach day trip", place: "ageeba", tags: ["Beach", "Travel"], time: "12:20", month: 8,
    description: "Clearest water I have ever seen in Egypt. Climbed down the cliff path, swam until we were pruney and then realised we had to climb back up." },
  { title: "Snorkelling the Blue Hole", place: "blue-hole", tags: ["Travel", "Nature", "Firsts"], time: "10:00", month: 10,
    description: "Omar dove, I snorkelled along the edge like a coward. The drop off looks like the end of the world. Saw a turtle for maybe four seconds.",
    captions: ["The edge of the Blue Hole", "Turtle (blurry, sorry)"] },
  { title: "Dinner on the Dahab lagoon", place: "dahab-lighthouse", tags: ["Food", "Travel", "Friends"], time: "20:30", song: "Riptide - Vance Joy",
    description: "Cushions on the sand, cats under the table and grilled calamari. The mountains across the gulf go pink and then purple, and then you see Saudi lights on the other side." },
  { title: "Sunrise on Mount Sinai", place: "mount-sinai", tags: ["Nature", "Travel", "Firsts"], time: "05:10", month: 10,
    description: "Started climbing at 1 am. Freezing, exhausted, and grumpy until the sun came up over the mountains. Then completely silent. Everybody was just watching.",
    captions: ["750 steps of repentance", "The moment it came up"] },
  { title: "El Gouna weekend", place: "el-gouna", tags: ["Beach", "Friends"], time: "21:15",
    description: "Kitesurfing lesson in the morning (fell 40 times), dinner in downtown at night (ate for 40 people). Good balance." },
  { title: "Boat trip to Ras Mohammed", place: "ras-mohammed", tags: ["Nature", "Travel"], time: "09:40",
    description: "Two dive spots and a lunch of rice and fish on the boat deck. The coral wall at Shark Reef looked like someone painted it." },
  { title: "Karnak at golden hour", place: "karnak", tags: ["History", "Travel"], time: "16:50", month: 2,
    description: "Walking between the columns of the hypostyle hall when the light comes in sideways. Felt very small, in a good way." },
  { title: "Hot air balloon over Luxor", place: "luxor-west-bank", tags: ["Travel", "Firsts"], time: "06:00", month: 2,
    description: "Woke up at 4 am for this and it was worth every minute. Sixty balloons rising over the Valley of the Kings at the same time.",
    captions: ["Balloons everywhere", "The Nile from above", "Landing in a sugar cane field"] },
  { title: "Philae by boat", place: "philae", tags: ["History", "Travel"], time: "11:00", month: 2,
    description: "Small motorboat to the island, Nubian music on the captain's phone. The temple was moved stone by stone to save it, which still blows my mind." },
  { title: "A night in the Nubian village", place: "gharb-soheil", tags: ["Travel", "Food"], time: "19:45", month: 2, song: "Ahwak - Abdel Halim Hafez",
    description: "Blue and yellow houses, a baby crocodile at the guest house (why), and the best molokhia of the trip. We slept on the roof under the stars." },
  { title: "Floating in Cleopatra's Spring", place: "siwa", tags: ["Travel", "Nature"], time: "08:15", month: 11,
    description: "Eleven hours on the road to Siwa and the first thing we did was jump into the spring. Dates, salt lakes and absolutely no phone signal for three days." },
  { title: "Pottery class in Tunis Village", place: "tunis-village", tags: ["Family", "Firsts"], time: "11:30",
    description: "My bowl looks like a hat. Mum's looks like a professional made it. The view over Lake Qarun from the guest house made up for my pottery skills." },
  { title: "Istanbul with the girls", place: "galata-tower", tags: ["Travel", "Friends"], time: "18:30", month: 5,
    description: "First trip abroad without family. Simit for breakfast every day, ferries across the Bosphorus and way too many photos of cats.",
    captions: ["Galata at dusk", "Ferry to Kadıköy", "Cat #47"] },
  { title: "Petra by night", place: "petra", tags: ["Travel", "History"], time: "20:30", month: 4,
    description: "Walked through the Siq in the dark with hundreds of candles leading to the Treasury. Someone played a flute and nobody talked." },
  { title: "Mum's birthday dinner", place: "cairo-festival-city", tags: ["Family", "Birthday", "Food"], time: "20:00", song: "Enta Omri - Umm Kulthum",
    description: "Surprise dinner with the whole family. Dad booked the table, I handled the cake, my brother forgot the candles. She said it was the best birthday in years.",
    captions: ["The cake", "Blowing out (borrowed) candles"] },
  { title: "Surprise birthday for Omar", place: "maadi-corniche", tags: ["Birthday", "Friends"], time: "22:00",
    description: "We told him we were just getting shawarma. Twelve people jumped out from behind a car. He screamed. Then he cried a little. Then he ate most of the cake." },
  { title: "First iftar of Ramadan", place: "al-azhar-park", tags: ["Ramadan", "Family", "Food"], time: "17:45", month: 3,
    description: "The whole family around one long table. Dates, qamar el din and my aunt's mahshi. Fanous lights all over the street on the way home." },
  { title: "Suhoor with the uni group", place: "el-fishawy", tags: ["Ramadan", "Friends", "University"], time: "02:30", month: 3,
    description: "Foul, falafel and way too much tea at 2:30 am, then we all went home and slept through the morning lecture." },
  { title: "Eid morning", place: "maadi-corniche", tags: ["Family"], time: "07:30", month: 4,
    description: "Eid prayer, then kahk at grandma's, then the yearly fight about who gets to give the kids their eidiya first." },
  { title: "My first day at work", place: "cairo-festival-city", tags: ["Firsts"], time: "09:00",
    description: "New laptop, new badge, no idea where the bathroom is. Everybody was really kind. Had lunch alone and that was fine." },
  { title: "Moving into the new apartment", place: "auc-new-cairo", tags: ["Family", "Firsts"], time: "15:00",
    description: "Boxes everywhere. Dad assembled the bed backwards twice. We ate pizza on the floor because the table was still in pieces." },
  { title: "Baby's first steps", place: "montaza", tags: ["Family", "Firsts"], time: "17:30",
    description: "Four steps across the grass and then he sat down very proudly. I was so busy cheering I almost forgot to film it." },
  { title: "Friday football", place: "cairo-university", tags: ["Friends"], time: "16:00",
    description: "Lost 7-5, but I scored two and nobody can take that away from me. Feet hurt for three days." },
  { title: "Road trip playlist debate", place: "tunis-village", tags: ["Friends", "Music", "Travel"], time: "12:00", song: "Viva La Vida - Coldplay",
    description: "Two hours of driving, ninety minutes of arguing about the playlist. Compromise: Coldplay, then Wegz, then Fairuz. Somehow it worked.",
    captions: ["Window seat", "The playlist committee"] },
  { title: "Rainy day in Zamalek", place: "diwan-zamalek", tags: ["Friends"], time: "15:30", month: 12, song: "Nassam Alayna El Hawa - Fairuz",
    description: "It rained for real for once. Ran from café to café, ordered hot chocolate everywhere and got completely soaked anyway." },
  { title: "Night swim in Sahel", place: "marassi", tags: ["Beach", "Friends"], time: "23:30", month: 8,
    description: "The water was warmer than the air. Somebody brought glow sticks and we looked ridiculous and it was perfect." },
  { title: "Volunteering at the food bank", place: "cairo-festival-city", tags: ["Ramadan", "Friends"], time: "11:00", month: 3,
    description: "Packed four hundred Ramadan boxes in one morning. My back hated me but it was the best kind of tired." },
  { title: "Old family photos at grandma's", place: "maadi-corniche", tags: ["Family"], time: "18:00",
    description: "Grandma brought out the old album and we found dad with a moustache in the eighties. We scanned some of them so they are finally safe.",
    captions: ["Dad, 1987", "Grandma and grandpa's wedding"] },
  { title: "Midnight drive to the pyramids", place: "giza-pyramids", tags: ["Friends"], time: "00:30",
    description: "Couldn't sleep, so four of us drove out to look at the pyramids in the dark. Ate feteer on the hood of the car while the light show was ending." },
];

/** Description pieces for existing memories that have none, picked by keywords in the title. */
export const DESCRIPTION_POOLS: { keywords: string[]; lines: string[] }[] = [
  { keywords: ["beach", "sea", "swim", "sahel", "coast", "dahab", "gouna", "alex"], lines: [
    "The water was cold at first and then nobody wanted to get out.",
    "Sand in everything for a week afterwards, no regrets.",
    "We stayed until the sun went down and the lifeguard told us to leave." ] },
  { keywords: ["birthday", "bday", "cake", "party"], lines: [
    "The cake was too sweet and everybody had two slices anyway.",
    "Somebody forgot the candles, so we used a lighter and sang twice as loud.",
    "Best surprise of the year, the face says it all." ] },
  { keywords: ["dinner", "lunch", "breakfast", "food", "eat", "cafe", "coffee", "restaurant"], lines: [
    "Ordered way too much and still went back for dessert.",
    "The food took an hour, the conversation took three.",
    "We will be talking about that plate for a long time." ] },
  { keywords: ["trip", "travel", "flight", "road", "visit", "tour"], lines: [
    "The drive was long and the playlist was longer.",
    "Every corner looked like a postcard.",
    "Already planning the next time we go back." ] },
  { keywords: ["uni", "college", "exam", "graduation", "class", "school", "project"], lines: [
    "So many late nights led up to this day.",
    "We laughed about the stress like it wasn't us a week ago.",
    "Proud of all of us." ] },
  { keywords: ["family", "mum", "mom", "dad", "grandma", "grandpa", "sister", "brother", "baby"], lines: [
    "Everyone talking at the same time, which is how we like it.",
    "Grandma told the same story again and we listened like it was the first time.",
    "Moments like this are the reason I started keeping this archive." ] },
];

export const GENERIC_LINES = [
  "It didn't feel special while it was happening, and now I think about it all the time.",
  "Writing this down so I never forget how the day felt.",
  "Good people, good weather, nowhere to be.",
  "One of those days that went exactly right for no reason.",
  "We said we would do this more often. We should.",
  "Small day, big memory.",
];

export const PHOTO_CAPTIONS = [
  "Golden hour", "The view from up there", "Before everyone arrived", "Candid, and my favourite",
  "Second attempt at the group photo", "Look at that sky", "Somebody's thumb is in this one",
  "Right before it started raining", "The best seat in the house", "Worth the walk",
];

export const COMMENTS = [
  "Take me with you next time!",
  "This view is unreal.",
  "Miss this so much.",
  "Who took this photo? It's so good.",
  "We need to go back before the summer ends.",
  "I still can't believe we did this.",
  "My favourite day of the year, honestly.",
  "Why wasn't I invited 😤",
  "The colours in the second photo!",
  "Saving this for when I need a good day.",
  "Remember how cold it was?",
  "Same time next year, no excuses.",
  "This made me smile on a long day.",
  "You look so happy here.",
  "Ok I'm booking a trip right now.",
  "The food alone is worth it.",
  "Can you send me the full-size photos?",
  "Never forget the car battery saga.",
];

export const SAVED_PLACE_NOTES = [
  "Go in spring before it gets too hot. Book the guest house early.",
  "Omar says the best time is right after sunrise.",
  "Ask Hana for the name of the guide she used.",
  "Bring cash, cards don't work everywhere there.",
  "Weekend trip idea for after finals.",
  "Went once as a kid, want to see it again properly.",
  "Take mum here for her birthday.",
  "Need a 4x4 for the last part of the road.",
];

export const FEEDBACK_TEXTS = [
  "Loved it, exactly the kind of place I like.",
  "Too crowded on the weekend.",
  "Nice, but too far for a day trip.",
  "Already been there, show me something new.",
  "Great suggestion, went last Friday.",
  "Not really my thing.",
];

export const DEVICES = [
  { name: "Pixel 8", ua: "Dawenha/1.0 (Android 15; Pixel 8)" },
  { name: "iPhone 15", ua: "Dawenha/1.0 (iOS 18.2; iPhone15,4)" },
  { name: "Samsung Galaxy S24", ua: "Dawenha/1.0 (Android 14; SM-S921B)" },
  { name: "Chrome on Windows", ua: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36" },
  { name: "Safari on macOS", ua: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15" },
];
