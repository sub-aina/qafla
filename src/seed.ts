import type { EventInput } from './server';

const DAY = 86_400_000;
/** A date `days` from now at a fixed local time. */
function at(now: number, days: number, hour: number, minute = 0) {
  const d = new Date(now + days * DAY);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

/** Six sample events, dated from today so they always show as upcoming. */
export const sampleEvents = (now: number): EventInput[] => [
  {
    title: 'Night Sky Camp',
    category: 'camp',
    description: 'One night by Khanpur Lake with telescopes, a bonfire and a dinner cooked on site. Tents are shared by two.',
    startsAt: at(now, 12, 16),
    place: 'Khanpur Lake',
    fee: 4500,
    capacity: 24,
    schedule: '4:00 PM  Leave from F-6 Markaz\n6:00 PM  Set up tents\n8:00 PM  Dinner and bonfire\n10:00 PM  Stargazing with telescopes\n9:00 AM  Breakfast, then back to Islamabad',
    included: 'Return transport\nShared tent and sleeping mat\nDinner and breakfast\nTelescope session',
  },
  {
    title: 'Hunza Winter Trip',
    category: 'trip',
    description: 'Five days in Hunza and the Khunjerab Pass. A captain travels with each coaster. Bring warm clothes.',
    startsAt: at(now, 26, 5, 30),
    place: 'Hunza Valley',
    fee: 38000,
    capacity: 30,
    schedule: 'Day 1  Islamabad to Chilas\nDay 2  Chilas to Karimabad\nDay 3  Khunjerab Pass\nDay 4  Attabad Lake and Passu\nDay 5  Back to Islamabad',
    included: 'Coaster transport\nHotel rooms, 3 to a room\nBreakfast and dinner\nKhunjerab entry fee',
  },
  {
    title: 'Intro to Figma Workshop',
    category: 'workshop',
    description: 'A three-hour hands-on session for beginners. You design a simple app screen and leave with the file. Bring a laptop.',
    startsAt: at(now, 5, 14),
    place: 'NSTP, NUST H-12',
    fee: 1500,
    capacity: 20,
    schedule: '2:00 PM  Figma basics\n3:00 PM  Layouts and components\n4:00 PM  Design your own screen\n4:45 PM  Show and tell',
    included: 'Tea and snacks\nPractice files',
  },
  {
    title: 'Margalla Sunrise Hike',
    category: 'hangout',
    description: 'An easy early hike on Trail 5 to see the sunrise over Islamabad, then paratha breakfast at Saidpur.',
    startsAt: at(now, 3, 5),
    place: 'Trail 5, Margalla Hills',
    fee: 800,
    capacity: 40,
    schedule: '5:00 AM  Meet at the Trail 5 car park\n6:15 AM  Sunrise at the viewpoint\n7:30 AM  Breakfast at Saidpur Village',
    included: 'Breakfast\nA guide who knows the trail',
  },
  {
    title: 'Neelum Valley Camp',
    category: 'camp',
    description: 'Three days camping by the river in Keran and Sharda. Good for first-time campers.',
    startsAt: at(now, 40, 6),
    place: 'Keran, Neelum Valley',
    fee: 22000,
    capacity: 25,
    schedule: 'Day 1  Islamabad to Keran\nDay 2  Sharda and Arang Kel\nDay 3  Back to Islamabad',
    included: 'Transport\nTents and sleeping bags\nAll meals\nArang Kel chairlift',
  },
  {
    title: 'Board Game Night',
    category: 'hangout',
    description: 'Catan, Codenames and chai. Come alone or with friends; we mix tables so everyone plays.',
    startsAt: at(now, 8, 19),
    place: 'Kuch Khaas, F-6/3',
    fee: 600,
    capacity: 32,
    schedule: '7:00 PM  Doors open\n7:30 PM  First games\n9:30 PM  Final round',
    included: 'Chai and biscuits\nAll games',
  },
];
