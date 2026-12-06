/**
 * Text for the demo "course stories" (see STORIES in services/demoData.js): how each demo
 * course did in the previous term, what its teacher changed, and the complaints that drive the early
 * warnings. Same rules as demoContent.js: every comment is used at most once per demo set,
 * no "sir"/"madam", mostly English with some Banglish.
 *
 * issues: complaints about one theme, written so that Feedback Intelligence finds that theme
 *         with a negative tone. "mixed" ones also praise something (rating 3), "negative"
 *         ones do not (rating 1-2).
 * past:   comments from the previous term's batch for the same courses.
 * actions: "You said, we did" updates, by course profile.
 */

const issues = {
  // Teacher box.
  pace: {
    negative: [
      "The pace is far too fast. By the time I copy one derivation, the next one is already on the board.",
      "Classes move so quickly that I could not keep up after the first few weeks.",
      "Too fast for most of us. Two chapters were finished in a single week.",
      "Onek fast poran, note nite nite e class shesh hoye jay.",
      "Rushed through the last three topics just before the CT, nobody could follow.",
      "The lecture speed is a real problem, it is difficult to understand anything in class.",
      "Slides change too quickly to read them, let alone take notes.",
      "Class er speed eto beshi je proshno korar shujog o pai na.",
      "Everything feels hurried. A topic that needs two classes gets done in twenty minutes.",
      "Please slow down a little. Half the class is lost by the middle of the lecture.",
      "Too much content in too little time, and the fast pace makes it worse.",
      "Kichu bujhar agei porer topic e chole jay, khub fast.",
      "Derivations are rushed and confusing, nobody sees where each step comes from.",
      "Pace was a big problem. Many of us had to learn everything again from YouTube.",
      "Lectures are too rapid to follow without reading ahead, and most of us cannot read ahead every day.",
      "Fast pace er karone math gula ekdom bujhi nai.",
      "The second half of the course was rushed and we were not ready for the exam.",
      "Teaching is too fast and there is no time left for questions.",
      "Lecture speed is way too high, I lose track after ten minutes.",
      "Could not follow most classes because of the pace, it was frustrating. Most of us just copied the board.",
      "Very quick explanations, and when we ask to repeat, the answer is even quicker.",
      "Too fast, too many topics per class. Impossible to keep up.",
      "Racing through the syllabus this fast does not help anyone learn.",
      "Numericals are solved so fast that I only copy the answers without understanding them.",
    ],
    mixed: [
      "Knows the subject really well, but the pace is too fast for us to follow.",
      "Good teacher, but the lectures move a bit too quickly in the later chapters.",
      "The explanations are clear when the pace is slow, but most classes are rushed.",
      "Bujhano bhalo, kintu speed ta onek beshi, follow korte problem hoy.",
      "Content is useful, but we rushed through it and I had to study a lot on my own.",
      "Examples are nice, but the class moves too fast to write them down.",
      "I like the problem solving, but the speed makes it hard to keep up with the steps.",
      "Very knowledgeable. The only problem is the pace, especially before the CTs.",
      "Porano bhalo, but onek fast. Note korte korte bujha hoy na.",
      "The first month was well paced, but after that the pace got too fast and stressful.",
      "Interesting topics, but too fast. A recap at the start of class would help.",
      "Good command over the subject, though the speed of teaching is a problem for most of us.",
      "Doubts are answered nicely, but the lectures themselves are too fast.",
      "Board work is neat, but it gets erased too quickly to copy.",
      "Helpful outside class, but in class the pace is hard to follow.",
      "Overall okay, but the hurried pace in the last few weeks hurt our preparation.",
      "Lectures are rich in content but rushed, so a lot of it does not stick.",
      "The material itself is interesting, but the pace is too fast and I end up lost.",
    ],
  },

  // Teacher box.
  assessment: {
    negative: [
      "CT questions were much harder than anything solved in class, which felt unfair.",
      "Class test er question class er sathe mile na. Onek kothin chilo.",
      "Marks of the CTs were published very late, so we never knew where we stood.",
      "The marking felt unfair. Two similar answers got very different marks.",
      "Disappointing that the CT scripts were never returned to us.",
      "Exam questions came from topics that were only mentioned in passing, which was unfair.",
      "Exam questions were too lengthy to finish in the given time.",
      "CT te out of syllabus question deya hoyeche, eta thik na.",
      "Marking is very strict and there is no feedback on what was wrong.",
      "The quiz was announced one day before, which was really stressful.",
      "Result dite onek deri hoy, ar keno number kom pelam sheta bujhi na.",
      "The viva was confusing, the questions had nothing to do with what we studied.",
      "Too many tricky questions in the class tests, they do not test understanding at all.",
      "The second CT was far harder than the first and many of us failed it.",
      "The exam pattern changed without notice and many of us did badly.",
      "Partial marks are almost never given, even when most steps are correct.",
      "CT er marks ekhono pai nai, term final er age jana dorkar.",
      "Questions were confusing and some had mistakes in the given data.",
      "Exams test memorisation more than understanding, which is disappointing.",
      "Number deyar process clear na, same answer e alada marks.",
    ],
    mixed: [
      "Teaching is fine, but the CT questions are too difficult compared to the class examples.",
      "Lectures are good. The class tests, though, feel unfair at times.",
      "Porano bhalo, kintu exam er question onek kothin ar lengthy.",
      "Good teacher, but please return the scripts so we can learn from our mistakes.",
      "I learned a lot, but the marking scheme was confusing and never explained.",
      "Classes are helpful, though the exam questions were unfair and unexpected.",
      "Clear lectures, but CT marks take too long to come out.",
      "Bujhano bhalo lage, but marks er bepare kono feedback pai na.",
      "The course is interesting, but the tests are too tough for the time given.",
      "Solid teaching. The quizzes are the weak part, too tricky and too long.",
      "Nice explanations, but the exam questions did not match the practice problems.",
      "Learned the concepts well, but the CT results were disappointing for most of the class.",
      "Helpful in class. The marking, however, felt too harsh.",
      "Interesting lectures, but the grading of the class tests is confusing.",
    ],
  },

  // Course content box.
  materials: {
    negative: [
      "Slides are not shared after class, which is a big problem for revision.",
      "No proper lecture notes or reference book was suggested for this course.",
      "Slide gula share kora hoy na, exam er age khub problem hoy.",
      "The suggested book does not cover half the syllabus, and there are no handouts.",
      "Class notes are incomplete and no PDF is shared afterwards, so revising is difficult.",
    ],
    mixed: [
      "Content is fine, but without the slides it is hard to revise.",
      "Topics are good, but study materials were hard to find until the week before the exam.",
      "Good course, but the lack of reference materials until the last week was a problem.",
    ],
  },

  // Facilities box, sessional (lab) courses.
  lab: {
    negative: [
      "Half of the oscilloscopes in the lab are not working, we had to wait for another group to finish.",
      "Lab e kit er abostha kharap, onek gula kaj kore na.",
      "Too many students per kit. Only one person in the group actually gets to do the experiment.",
      "The function generators in the lab keep giving wrong outputs. Lots of time is wasted.",
      "Probes and connecting wires are broken or missing in most lab sessions.",
      "The lab PCs freeze all the time and the simulation software keeps crashing, very frustrating.",
      "We could not finish two experiments because the equipment was faulty.",
      "Breadboards in the lab are worn out, connections are loose all the time.",
      "The trainer kits are very old and many of the modules do not work.",
      "Only one multimeter for three groups in the lab, a frustrating waste of time.",
      "Kit kharap thakay experiment er result ashe na, pore report likhte problem hoy.",
      "The lab has no spare components, so a burnt IC means the whole group stops.",
      "Power supplies in the lab are unreliable and the readings are useless half the time.",
      "Software licences in the lab expired, which was a real problem, we had to bring our own laptops.",
      "The lab is too crowded during the sessional, hard to even see the setup.",
      "Equipment problem er jonno lab e onek shomoy nosto hoy.",
      "Many experiments were done only on paper because the hardware was missing.",
      "The lab needs proper maintenance, too many broken instruments.",
      "Practical work suffers because the kits are shared by too many groups.",
      "Oscilloscope er display thik moto ashe na, lab e reading nite kosto hoy.",
      "We wasted more time fixing the setup than doing the actual experiment.",
      "Not enough working kits in the lab, a big problem for a batch this size.",
      "Signal generators in our lab are outdated, the frequency range is too limited for the experiments.",
      "Lab safety is a worry, a few sockets are loose and dangerous.",
    ],
    mixed: [
      "The instructions are clear, but the lab equipment is in poor condition.",
      "Interesting topics, but half the lab kits are broken.",
      "The assistants are helpful, though the lab instruments are in bad shape.",
      "Lab e shikhar onek kichu ache, kintu kit gula kharap.",
      "Good set of topics, but the lack of working oscilloscopes in the lab is a problem.",
      "The sessions are useful, but the lab PCs are too old and the simulation software crashes.",
      "The manual is good, but the lab kits do not match it, which is confusing.",
      "I liked the topics, but broken equipment ruined many lab sessions.",
    ],
  },

  // Facilities box, theory courses.
  classroom: {
    negative: [
      "The projector in our classroom is so dim that the slides are hard to read.",
      "Half the fans in the room do not work, sitting through a long class is tough in summer.",
      "Classroom e mic nai, pichoner bench theke kichu shona jay na.",
      "The room is overcrowded, some of us sit on extra chairs near the door.",
      "Whiteboard markers are always dry, and the board is hard to read from the back.",
      "No working AC or fans, and the room gets unbearably hot.",
      "Electricity goes out often and there is no backup for the projector.",
      "The sound system is not working, the back rows cannot hear the lecture.",
      "Classroom er light kom, board dekha jay na thik moto.",
      "Benches are broken in the back rows, very uncomfortable.",
      "The Wi-Fi in the academic building is terrible, we cannot download anything in class.",
      "Noisy room next to the workshop, hard to concentrate.",
      "The projector cable keeps disconnecting, ten minutes lost every class.",
      "Room ta onek choto, shobar jonno jaiga hoy na.",
      "The board is too glossy, the writing is not visible because of the light reflection.",
    ],
    mixed: [
      "The classroom is okay, but the projector badly needs replacing.",
      "Room is fine, but the broken fans make too much noise.",
      "Facilities are mostly fine, except the broken benches at the back.",
      "Shob thik ache, shudhu projector ta kharap.",
      "Seating is fine, but there is no microphone for such a big room, which is a problem.",
      "The room is okay, but the torn projector screen is annoying.",
    ],
  },
};

// The previous term's batch (same courses, different students).
const past = {
  teacher: {
    positive: [
      "Very sincere about classes, never missed a single one.",
      "Explains the math behind every formula, which made the course enjoyable.",
      "One of the most approachable teachers in the department.",
      "Lectures were engaging and full of practical examples from industry.",
      "Khub bhalo poran, class korte bhalo lage.",
      "Solving numericals step by step on the board really helped.",
      "Always ready to help after class, even during the exam week.",
      "Made a heavy course feel easy and enjoyable.",
      "Clear explanations and well organised lectures throughout the term.",
      "I enjoyed this course mainly because of the teaching.",
      "Bujhanor style ta onek easy, sobai bujhte pare.",
      "Uses diagrams very well, the concepts stay in mind.",
      "Encourages discussion in class, which keeps everyone awake.",
      "Very patient with our questions, even the silly ones.",
      "Lectures connect theory with real devices, very motivating.",
      "Shob topic er basic theke shuru koren, eta onek kaje lage.",
      "Gave us extra classes before the term final, which helped a lot.",
      "Well prepared, punctual and friendly. Great experience.",
      "Taught us how to think, not just memorise formulas.",
      "Clear handwriting and neat board work, easy to follow.",
      "The best part was the problem-solving session at the end of each chapter.",
      "Explains with confidence and in simple language.",
      "Amar dekha onnotomo bhalo class, onek kichu shikhechi.",
      "Treats every student with respect and keeps the class lively.",
      "Very good at explaining hard derivations in a simple way.",
      "I liked how the lectures built up from simple ideas to the full system.",
      "Took time to make sure the weaker students understood too.",
      "Really enjoyed the class discussions and the worked examples.",
      "Very knowledgeable and explains with real enthusiasm.",
      "Porar proti agroho baraiye diyeche ei course ta.",
      "The teaching made me interested in taking this field further.",
      "Organised, clear and fair. Could not ask for more.",
      "Every class had something new and useful.",
      "Answers emails and messages quickly, very supportive.",
      "Lectures were easy to follow even for students who are weak in math.",
      "Kono topic bujhte na parle abar bujhay den, kokhono rag koren na.",
      "Always explains why a concept matters before going into the math.",
      "Strong command over the subject and very friendly in class.",
      "The course felt well planned from the first week to the last.",
      "Good use of short quizzes to keep us on track.",
      "Teaching quality was excellent this term.",
      "Classes were interactive and never boring.",
    ],
    mixed: [
      "Good lectures overall, though some classes started late.",
      "Explains well, but more numerical examples would have helped.",
      "The teaching is decent, but the class gets a bit monotonous after the first hour.",
      "Knows the subject, but the explanations could be more organised.",
      "Bhalo poran, tobe kichu topic aro detail e bujhale bhalo hoto.",
      "Fine teaching. Would like more time for questions at the end.",
      "Most classes were good, a few felt unprepared.",
      "Helpful teacher, but the handwriting on the board is hard to read.",
      "Overall okay. The class examples were often much easier than the real problems.",
      "Sometimes the lecture goes off topic, but it is still interesting.",
      "Average teaching. Some chapters were explained much better than others.",
      "Class gula moto-muti bhalo, tobe aro interactive hole bhalo hoto.",
      "Good intentions, but the explanations were sometimes confusing.",
      "Decent course. Would be better with more real-life examples.",
      "Theory was clear, but how to apply it was not shown enough.",
      "Classes were okay, but the voice is hard to hear from the back.",
      "Explains well when asked, but rarely checks if the class is following.",
      "Some lectures were excellent, others felt incomplete.",
      "Could be more engaging, but the content was covered properly.",
      "Fine overall, though makeup classes were scheduled at very short notice.",
      "Good teacher, but some topics needed more time.",
      "Nice person and fair, but the lectures could use more structure.",
    ],
    negative: [
      "Most lectures were confusing, the explanations jump around a lot.",
      "Classes were mostly reading from the slides, not much explanation.",
      "Very little interaction. We just copied what was on the board.",
      "Lectures were confusing and the examples did not help.",
      "Class e ki porano hoy bujhi na, nijer pore shikhte hoy.",
      "Teaching was disappointing, I learned more from the book.",
      "Many classes were missed and the makeup classes never happened.",
      "Explanations were unclear and doubts were not taken seriously.",
      "Boring lectures, difficult to stay focused.",
      "The class lacked structure, which made studying frustrating.",
    ],
  },
  content: {
    positive: [
      "The syllabus is well balanced between theory and numericals.",
      "Course content is very relevant for industry jobs.",
      "Topics follow a logical order, each builds on the last.",
      "The course outline was shared in the first week, very helpful.",
      "Content is up to date and interesting.",
      "Syllabus ta gochano, kon chapter er por kon ta porbo bujha jay.",
      "Good mix of fundamentals and applications.",
      "The chapters chosen are exactly what we need for higher studies.",
      "Course materials were shared regularly and were easy to follow.",
      "Liked that the topics are connected to real systems.",
      "Reference books suggested for each chapter were helpful.",
      "Content er quality bhalo, notun kichu shikhechi.",
      "Well organised course with clear objectives for each chapter.",
      "The syllabus is reasonable for one term.",
    ],
    mixed: [
      "Content is good, but a couple of chapters are outdated.",
      "The syllabus is a bit too long for one term.",
      "Topics are fine, but the course outline was shared late.",
      "Some chapters overlap with another course and could be trimmed.",
      "Course content bhalo, kintu kichu topic er reference pawa jay na.",
      "More application examples would make the content more interesting.",
      "Good topics overall, but the last chapter felt squeezed in.",
      "The theory part is heavy, more numericals would balance it.",
      "Interesting syllabus, but not enough real-world connection.",
      "Content is fine. It would be nice to cover a few recent technologies.",
    ],
    negative: [
      "The syllabus is outdated, many topics are no longer used in practice.",
      "Too many chapters for one term, impossible to study properly.",
      "The course objectives were never made clear.",
      "Content er kono reference book nai, khub problem hoy.",
      "Topics felt random and disconnected from each other.",
    ],
  },
  facilities: {
    classroom: {
      positive: [
        "The classroom is clean and well lit.",
        "Projector and sound worked fine all term.",
        "The new benches are comfortable.",
        "Room er environment bhalo, porte shubidha hoy.",
        "Facilities were adequate for this course.",
        "Good classroom, enough seats for everyone.",
      ],
      mixed: [
        "Room is fine, but the projector sometimes flickers.",
        "Facilities are okay, though the fans are noisy.",
        "The classroom is small for our batch, but manageable.",
        "Board quality could be better.",
        "Mostly fine, but the Wi-Fi rarely works in class.",
        "Projector thik ache, kintu fan gula ektu shobdo kore.",
        "Okay classroom, the back rows cannot hear well without a mic.",
        "Lighting is fine, but the windows have no curtains, so the slides wash out.",
      ],
      negative: [
        "The room gets very hot, the fans are not enough.",
        "The projector broke in the middle of the term and was never fixed.",
        "Seats are not enough, some students stand at the back.",
        "Too much noise from the corridor during classes.",
        "Board e lekha dekha jay na, light er problem.",
        "Electricity cuts during class with no backup.",
      ],
    },
    lab: {
      positive: [
        "The lab is well equipped for the experiments in this course.",
        "Lab staff kept the kits ready before every session.",
        "Lab e enough PC chilo, kono problem hoy nai.",
        "The instruments were in good condition this term.",
        "Each group had its own kit, which made the experiments easy.",
      ],
      mixed: [
        "The lab is decent, but a few kits need repair.",
        "Most equipment works, but the probes are often missing.",
        "The lab is okay, but it gets crowded.",
        "Lab er setup bhalo, tobe kichu instrument purono.",
        "Experiments run fine, but the PCs need updating.",
        "Okay lab, though the software is an old version.",
      ],
      negative: [
        "Too many faulty kits in the lab.",
        "Lab equipment is outdated and unreliable.",
        "Lab e computer kom, ek PC te tin jon.",
        "Experiments often failed because of broken instruments.",
      ],
    },
  },
};

/**
 * "You said, we did" updates by course profile. `when` places the update in time:
 *   between_terms: posted after last term's feedback (done ones were finished before this term's feedback)
 *   this_term:     posted in the last few days, in reply to this term's feedback
 * The facilities profile uses `lab` for a sessional course and `classroom` otherwise.
 */
const actions = {
  clear: [
    {
      theme: 'pace', status: 'done', when: 'between_terms',
      issue: 'Classes moved too fast, especially the derivations, and many of you could not keep up.',
      action: 'I now cover one main topic per class, start every class with a five-minute recap, '
        + 'and hold a problem-solving class before each class test.',
    },
    {
      theme: 'materials', status: 'done', when: 'between_terms',
      issue: 'Slides and notes were not shared after class, so revising was hard.',
      action: 'Slides and the solved examples are uploaded to Google Classroom on the same day as the lecture.',
    },
  ],
  fast: [
    {
      theme: 'pace', status: 'planned', when: 'this_term',
      issue: 'The last few chapters are going too fast and are hard to follow.',
      action: 'I will take two extra classes before the term final to go through the last chapters again, '
        + 'more slowly and with practice problems.',
    },
  ],
  exams: [
    {
      theme: 'assessment', status: 'done', when: 'between_terms',
      issue: 'Class test questions were very different from the examples solved in class.',
      action: 'Class test questions now follow the kind of problems solved in class, '
        + 'and a practice sheet is given a week before each test.',
    },
    {
      theme: 'assessment', status: 'in_progress', when: 'this_term',
      issue: 'CT marks come out late, and it is not clear why marks were cut.',
      action: 'I am publishing the marking scheme with each class test and showing the marked scripts in the next class. '
        + 'CT-1 and CT-2 are done; CT-3 is being marked now.',
    },
  ],
  dry: [
    {
      theme: 'teaching', status: 'planned', when: 'this_term',
      issue: 'Lectures are mostly read from the slides, and it is hard to stay focused.',
      action: 'From next week, each lecture will start with a real-world example or a short demonstration, '
        + 'and the slides will be used mainly for diagrams.',
    },
  ],
  lab: [
    {
      theme: 'lab', status: 'in_progress', when: 'between_terms',
      issue: 'Many lab kits and instruments do not work, and groups have to share them.',
      action: 'I sent a list of every faulty kit to the department. Four trainer kits have been repaired so far, '
        + 'and new probes and multimeters have been requested.',
    },
  ],
  classroom: [
    {
      theme: 'facilities', status: 'in_progress', when: 'between_terms',
      issue: 'The projector is too dim and several fans in the classroom do not work.',
      action: 'I reported both to the department office. The fans have been repaired, '
        + 'and a new projector lamp has been requested.',
    },
  ],
};

module.exports = { issues, past, actions };
