import Chapters, { type Chapter } from '../components/Chapters'
import Chips from '../components/Chips'
import Todo from '../components/Todo'

/**
 * Education — two institutions, and what was done inside each.
 *
 * This replaces Record, which was six tables of paperwork sorted by kind:
 * every role in one list, every prize in another, so Stanford and a New
 * Zealand secondary school were interleaved throughout and a reader had to
 * reassemble the chronology themselves. Sorted by place instead, it reads
 * in one pass — here is where he is, here is what he runs there, here is
 * what he did before.
 *
 * The clubs sit with the institution rather than in a leadership list,
 * because that is what they are: things run inside a school.
 *
 * The content is ON the page, not behind a click. It was four tiles —
 * Coursework, Leadership, Leadership, Awards — each a box with a name and
 * READ MORE in it, opening a sheet. Measured at 1280×820 that left two
 * thirds of both screens empty while every fact on the page sat behind a
 * click, and the four tiles were indistinguishable from each other: the
 * only thing a reader could see was that there was something they had not
 * been shown. A list of eight courses and a list of three offices are not
 * big enough to need hiding. They are set out instead, under a label each,
 * and the whole section is readable without pressing anything.
 *
 * What a tile is still for, elsewhere on this site, is a piece of work
 * with a number on its face and a case study behind it. That is a
 * different thing from a list, and Work/Impact keeps it.
 */

const COURSEWORK = [
  'Data structures & algorithms', 'Advanced algorithms', 'Computer security',
  'Internet architecture & protocols', 'Machine structures', 'Probability',
  'Artificial intelligence', 'Machine learning',
]

/**
 * The school record, cut hard. Ivan sent five years of it; what is here is
 * the part that would still matter to someone reading in ten years —
 * firsts, a world placing, national olympiads. The form prizes and the
 * competition distinctions are real and are deliberately not here: a
 * portfolio that lists everything tells a reader you could not tell which
 * parts counted.
 */
/* Ordered by prestige, which here means two things in this order: how
   big the field was, and how scarce the placing in it. So a world first
   before a national first, a national first before a national second, a
   named placing before a medal band, a placing before a grade, and a
   national field before one school.

   The two arguable ones, said out loud so the next person does not have
   to re-derive them. Second in New Zealand sits above the olympiad
   medals because a medal there is a band and a placing is a place, even
   though the olympiad field is the more selective of the two. And five
   years first in year sits below the national results and above the
   grades: it is one school, which caps it, but it is a placing and it is
   five of them.

   `7A* and 1A` is NOT in this list, and used to be. It is now set in
   the results strip at the top of the chapter, at four times the size
   and with the ATAR a New Zealand reader can actually read it against.
   Leaving it here as well made it the one line a reader meets twice on
   one screen, and the second time was the smaller one. */
const KINGS_HONOURS = [
  { what: 'Top in the World', where: 'Cambridge AS-Level Thinking Skills', when: '2023' },
  { what: 'Top in New Zealand', where: 'Cambridge AS-Level Music', when: '2023' },
  { what: 'First in New Zealand, twice', where: 'Otago Senior Science Quiz, Years 12 and 13', when: '2023, 2024' },
  { what: 'Second in New Zealand', where: 'NZ Physics and Maths Competition', when: '2021' },
  { what: 'Silver medal', where: 'New Zealand Chemistry Olympiad', when: '2024' },
  { what: 'Bronze medal', where: 'New Zealand Physics Olympiad', when: '2023' },
  { what: 'Australasian Schools Debate Championships', where: 'Premier Advanced 1 team', when: '2024' },
  { what: 'First in year, five years running', where: 'King’s College', when: '2020 – 2024' },
  { what: 'Scholarship, Calculus and Physics', where: 'NZQA', when: '2022 – 2023' },
  { what: 'Summa cum laude', where: 'National Latin Exam', when: '2021' },
  { what: 'A+ with distinction', where: 'University of Auckland Young Scholars, MATHS199', when: '2024' },
]

/* Cultural, then academic, then the prefect body: Ivan's order, which is
   also the useful one, running from what he was elected to do to the body
   he sat on rather than from the grandest title down.
   
   Head Prefect (Academic) and President of the Scholars' Common Room are
   ONE office, not two. They were listed separately and that read as four
   posts where there are three. */
const KINGS_ROLES = [
  { org: 'Head Prefect (Cultural)', role: 'For all 30+ music and cultural groups', when: '2024' },
  { org: 'Head Prefect (Academic)', role: 'President of the Scholars’ Common Room, for tutoring and academic events', when: '2024' },
  { org: 'Senior Prefect', role: '1 of 15 representing the student body', when: '2024' },
]

const STANFORD_CLUBS = [
  { org: 'Mixed Company', role: 'Musical Director for Stanford’s oldest all-gender, all-genre a cappella group', when: '2026 – present' },
  { org: 'Phi Kappa Psi', role: 'Deputy Chair, Risk Management and Violence Intervention & Prevention', when: 'Sep 2026 – present' },
]

/**
 * One labelled block of the record.
 *
 * The label is set the same way everywhere on this page — the label face,
 * uppercase, at the smallest step, in --ink-2 — so Coursework, Leadership
 * and Awards read as four of the same thing rather than as four designs.
 * It is an h3 because that is what it is: the institution is the h2 above
 * it.
 */
function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="edu-panel">
      <h3 className="edu-panel-name">{title}</h3>
      {children}
    </section>
  )
}

/**
 * The shared index row. Both lists use it, both in --ink: the roles were
 * set in red and the prizes in ink, which made two lists on one page look
 * like two kinds of fact when they are the same kind.
 */
function Rows({ items, className }: {
  items: { org?: string; what?: string; role?: string; where?: string; when: string }[]
  className?: string
}) {
  return (
    <ul className={className ? `index ${className}` : 'index'}>
      {items.map((r) => (
        <li key={(r.org ?? r.what)! + r.when} className="index-row">
          <span className="index-main">{r.org ?? r.what}</span>
          <span className="index-sub">{r.role ?? r.where}</span>
          <span className="index-meta">{r.when}</span>
        </li>
      ))}
    </ul>
  )
}

export default function Education() {
  const chapters: Chapter[] = [
    {
      id: 'stanford',
      label: 'Stanford',
      body: (
        <>
          <p className="eyebrow" data-reveal>University</p>
          <h2 className="chapter-head" data-reveal>Stanford University</h2>
          <p className="edu-deg" data-reveal>
            B.S. Computer Science, B.S. Mathematics
            <span>Graduation: June 2028</span>
          </p>

          {/* Eight courses and two clubs: two short columns, side by side,
              and the screen is full without either being cropped. */}
          <div className="edu-panels edu-panels-split" data-reveal>
            <Panel title="Coursework">
              <Chips items={COURSEWORK} label="Coursework" />
            </Panel>
            <Panel title="Leadership">
              <Rows items={STANFORD_CLUBS} className="edu-roles" />
            </Panel>
          </div>
        </>
      ),
    },
    {
      id: 'kings',
      label: 'King’s College',
      body: (
        <>
          <p className="eyebrow" data-reveal>High School</p>
          <h2 className="chapter-head" data-reveal>King’s College, Auckland</h2>
          {/* The results, at a size that matches what they are.
              
              This was one line of 11px uppercase grey under the heading:
              "7A* AND 1A AT CAMBRIDGE INTERNATIONAL A-LEVEL", set in the
              same micro-caps as every label on the page and in --ink-3,
              which is 2.9:1 on this paper. The strongest number in the
              section was the quietest thing in it.
              
              Three readings of one record, because this page has three
              audiences and no single scale reaches them. A Cambridge
              reader knows what 7A* means and has never seen an ATAR; a
              New Zealand or Australian reader knows exactly where 99.95
              sits and would have to look up A*; a US admissions reader
              knows 1590 and neither of the others. Giving one figure and
              hoping is how a result goes unread.
              
              Dux is in the strip rather than on its own line above it,
              which is where it was. One sentence of grey body text over
              a row of red figures read as a caption that had come adrift
              from them, and it cost the chapter the 42px that made it
              overflow at 1280x820. It is the same four facts; they are
              now one object. */}
          <ul className="edu-scores" data-reveal>
            <li><b>Dux</b><span>Valedictorian, 2024</span></li>
            <li><b>7A* and 1A</b><span>Cambridge International A-Level</span></li>
            <li><b>99.95</b><span>ATAR equivalent</span></li>
            <li><b>1590</b><span>SAT, out of 1600</span></li>
          </ul>

          {/* Stacked rather than side by side. Twelve prizes next to three
              offices would leave the prize column a third of the width,
              and these titles wrap badly under about 24rem — the roles go
              across the top at full width and the prizes run underneath in
              two columns, which is the arrangement that fits twelve rows
              on one screen. */}
          <div className="edu-panels" data-reveal>
            <Panel title="Leadership">
              <Rows items={KINGS_ROLES} className="edu-roles edu-roles-across" />
            </Panel>
            <Panel title="Awards">
              <Rows items={KINGS_HONOURS} className="edu-honours" />
            </Panel>
          </div>
        </>
      ),
    },
  ]

  return (
    <Chapters title="My Education" chapters={chapters}>
      <Todo>
        There is nothing under Stanford but coursework and two clubs — if there
        are results, grants or awards from the last two years, this is where
        they go.
      </Todo>
    </Chapters>
  )
}
