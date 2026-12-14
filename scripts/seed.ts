import {db, queryClient} from '@/db/client';
import {events, organizations} from '@/db/schema';
import {resetDb} from '../tests/helpers/db';

const daysFromNow = (n: number) => new Date(Date.now() + n * 24 * 60 * 60 * 1000);

async function main() {
  await resetDb();

  const [ngoding, hima] = await db
    .insert(organizations)
    .values([
      {name: 'Komunitas Ngoding Bareng', slug: 'ngoding-bareng'},
      {name: 'HIMA Informatika', slug: 'hima-if'},
    ])
    .returning();

  await db.insert(events).values([
    {
      orgId: ngoding.id,
      title: 'Workshop Next.js Dasar',
      slug: 'workshop-nextjs',
      venue: 'Co-working Space, Jakarta',
      startsAt: daysFromNow(14),
      price: 50_000,
      quota: 50,
      status: 'published',
    },
    {
      orgId: ngoding.id,
      title: 'Meetup Gratis: Ngobrol Backend',
      slug: 'meetup-backend',
      venue: 'Online (Zoom)',
      startsAt: daysFromNow(7),
      price: 0,
      quota: 30,
      status: 'published',
    },
    {
      orgId: hima.id,
      title: 'Seminar Karier IT',
      slug: 'seminar-karier',
      venue: 'Aula Kampus',
      startsAt: daysFromNow(21),
      price: 25_000,
      quota: 5,
      holdMinutes: 10,
      status: 'draft',
    },
  ]);

  console.log('✅ Seed selesai: 2 organisasi, 3 event');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => queryClient.end());
