"""Word lists used by the analysers.

Valences use the VADER scale (-4 very negative ... +4 very positive).
Banglish keys are stored in their canonical spelling (see text.canon), so
"bhalo", "valo", "valoo" and "bhaloo" all hit the same entry.
"""

# --- English: course-feedback words VADER does not know (or rates differently) ---
DOMAIN_LEXICON = {
    "punctual": 1.6, "regular": 0.6, "irregular": -1.3, "irregularly": -1.3,
    "organized": 1.4, "organised": 1.4, "well-organized": 1.9, "well-organised": 1.9,
    "disorganized": -1.6, "disorganised": -1.6, "structured": 1.1, "unstructured": -1.1,
    "understand": 0.9, "understood": 0.9, "understandable": 1.5, "understanding": 0.6,
    "interactive": 1.3, "informative": 1.5, "knowledgeable": 1.8, "insightful": 1.8,
    "monotonous": -1.6, "outdated": -1.3, "obsolete": -1.3, "rushed": -1.3, "hurried": -1.1,
    "lengthy": -0.8, "insufficient": -1.4, "lacking": -1.3, "missing": -1.0,
    "cooperative": 1.6, "approachable": 1.6, "patient": 1.2, "dedicated": 1.6, "sincere": 1.6,
    "late": -1.0, "absent": -1.1, "slow": -0.6, "crowded": -1.0, "overcrowded": -1.4,
    "malfunctioning": -1.6, "pressure": -1.0, "overloaded": -1.5, "unprepared": -1.5,
    "prepared": 0.9, "properly": 0.8, "proper": 0.8, "improper": -1.2,
    "irrelevant": -1.2, "relevant": 0.9, "unfair": -1.8, "biased": -1.6, "partial": -0.8,
    "excessively": -0.9,          # produced by the "too <neutral word>" rule
    "needs_improvement": -1.3,    # "needs improvement", "should be better", ...
    "suggest_if": 0.0,            # "it would be better if ...": a wish, not a judgement
    "too_fast": -1.4, "not_working": -1.6, "on_time": 1.2, "over_head": -1.8,
    "notdone": -0.8,              # Banglish "<verb> na" with no sentiment word in scope
    "out_of_syllabus": -1.4, "reads_slides": -1.1, "noisy": -1.0, "please": 0.0, "kindly": 0.0,   # requests are not praise
}

# Phrases rewritten before scoring (regex, replacement). Applied to the English stream.
ENGLISH_PHRASES = [
    (r"\b(?:needs?|need to|has to|have to|must|should|could|can) (?:be )?(?:improved?|improvement|better|more better)\b", " needs_improvement "),
    (r"\b(?:room|scope|space) for improvement\b", " needs_improvement "),
    (r"\b(?:it )?(?:would|will|could) (?:be )?(?:much |very |more )?(?:better|good|nice|great|helpful) if\b", " suggest_if "),
    (r"\bwould (?:have been|be) (?:better|good|nice|helpful)\b", " suggest_if "),
    (r"\b(?:too|very|so|really|extremely|quite) (?:fast|quick|quickly|rapid|rapidly|hurriedly|speedy)\b", " too_fast "),
    (r"\b(?:does ?n[o']?t|do ?n[o']?t|is ?n[o']?t|are ?n[o']?t|not) (?:work|working|function|functioning)\b", " not_working "),
    (r"\bout of order\b", " not_working "),
    (r"\b(?:on|in) time\b", " on_time "),
    (r"\b(?:out of|outside|outside of|beyond) (?:the )?syllabus\b", " out_of_syllabus "),
    (r"\bsyllabus outside\b", " out_of_syllabus "),
    (r"\bas well\b", " also "),
    (r"\bno doubt\b", " certainly "),
    (r"\bno (?:comments?|suggestions?|complaints?)\b", " no_comment "),
    (r"\bnothing (?:more |else )?to (?:say|add|comment)\b", " no_comment "),
    (r"\b(?:just|only|simply|merely) reads? (?:out |from )?(?:the )?(?:slides?|book|notes)\b", " reads_slides "),
    (r"\breads (?:out |from )?(?:the )?slides\b", " reads_slides "),
    (r"\b(?:very|too|so|lots of|a lot of|too much|much) noise\b", " noisy "),
    (r"\b(?:heavy|high|huge|massive) (?:workload|pressure|load)\b", " overloaded "),
    (r"\b(?:workload|pressure|load) (?:is|was|are|were|seems) (?:very |too |so |really )?(?:high|heavy|huge|much)\b", " overloaded "),
    (r"\btoo (?:many|much)\b", " excessively "),
    (r"\bover (?:my|our) heads?\b", " over_head "),
]

# --- Banglish (romanised Bangla) -> English gloss -------------------------------------
# An empty gloss means "drop the word" (pronouns, particles, case markers).
BANGLISH_GLOSS = {
    # evaluation words
    "valo": "good", "valoi": "good", "valobasi": "love", "valobasa": "love", "valolage": "like",
    "karap": "bad", "karaf": "bad", "baje": "bad", "jos": "awesome", "darun": "great",
    "osadaron": "excellent", "osadharon": "excellent", "sundor": "nice", "comotkar": "wonderful",
    "comatkar": "wonderful", "pocha": "terrible", "faltu": "useless", "bekar": "useless",
    "jamela": "hassle", "kotin": "difficult", "sohoj": "easy", "sojo": "easy", "sohojbodo": "easy",
    "moja": "fun", "mojar": "fun", "biroktikor": "annoying", "birokto": "annoyed",
    "upokari": "helpful", "upokar": "benefit", "upokarito": "benefited", "sahajo": "help", "sahajjo": "help",
    "sahajokari": "helpful", "dononobad": "thanks", "donobad": "thanks", "dhonnobad": "thanks",
    "kritoggo": "grateful", "kritogo": "grateful", "obohela": "neglect", "ojotno": "negligence",
    "jotno": "care", "valobeshe": "lovingly", "jotnosil": "caring", "antorik": "sincere", "antorikota": "sincerity",
    "vodro": "polite", "odro": "rude", "beyadob": "rude", "ragi": "angry", "rag": "anger", "rage": "angrily",
    "voi": "fear", "voy": "fear", "somosa": "problem", "somossa": "problem", "somosya": "problem",
    "osubida": "inconvenience", "subida": "convenience", "sukida": "convenience", "kosto": "hardship",
    "dukko": "sad", "kusi": "happy", "santusto": "satisfied", "osantusto": "dissatisfied",
    "puran": "outdated", "purono": "outdated", "notun": "new", "adunik": "modern",
    "porisker": "clear", "poriskar": "clear", "spsto": "clear", "sposto": "clear", "aspsto": "unclear",
    "gulmal": "confusing", "gulie": "confused", "guliye": "confused", "valomoto": "properly",
    "tikmoto": "properly", "tik": "fine", "tikache": "fine", "noshto": "broken", "nosto": "broken",
    "kharap": "bad", "deri": "late", "ashtay": "late",
    # intensifiers / dampeners
    "onek": "very", "kub": "very", "ekdom": "totally", "ekebare": "totally", "sobceye": "most",
    "aro": "more", "beshi": "too", "besi": "too", "ektu": "slightly", "kicuta": "somewhat",
    "mottamuti": "fairly", "kom": "insufficient", "komi": "insufficient", "ati": "very",
    # verbs and verb forms (understand / explain / teach / give / come ...)
    "bujhi": "understand", "buji": "understand", "bujte": "understand", "bujtam": "understand",
    "bujlam": "understood", "bujci": "understood", "bujesi": "understood", "bujeci": "understood",
    "buja": "understanding", "boja": "understanding", "bojar": "understanding", "bujai": "explains",
    "bujan": "explains", "bujay": "explains", "bujano": "explaining", "bujanor": "explaining",
    "bujiye": "explaining", "bujate": "explain", "bujaite": "explain", "bujaten": "explain",
 "pore": "teaches", "poran": "teaches", "porai": "teaches", "poray": "teaches",
    "poracen": "teaches", "porano": "teaching", "poranor": "teaching", "porasona": "studies",
    "pora": "study", "porte": "study", "dey": "gives", "dei": "gives", "den": "gives", "dite": "give",
    "dien": "gives", "dicen": "gives", "ase": "comes", "asen": "comes", "asi": "come", "aste": "come",
    "kore": "does", "koren": "does", "kori": "do", "korte": "do", "korano": "conducting", "koran": "conducts",
    "hoy": "happens", "hoi": "happens", "hobe": "will", "de": "give", "jai": "goes", "jay": "goes",
    "hoto": "would", "hole": "if", "jodi": "if", "lage": "feels", "lagse": "feels", "lagce": "feels",
    "laglo": "felt", "pari": "can", "pare": "can", "paren": "can", "parci": "could", "parlam": "could",
    "sikci": "learned", "siklam": "learned", "sikte": "learn", "sikano": "teaching", "sekan": "teaches",
    "seka": "learning", "jani": "know", "jante": "know", "janen": "knows", "bole": "says", "bolen": "says",
    "dorkar": "need", "proyojon": "need", "ucit": "should", "ucito": "should", "cai": "want",
    "chole": "goes", "calan": "runs", "calay": "runs", "suru": "start", "ses": "finish", "sesh": "finish",
    "katay": "wastes",
    # copulas / existence
    "ace": "is", "ache": "is", "acen": "is", "asilo": "was", "cilo": "was", "silo": "was", "cilen": "was",
    "tahle": "then", "tobu": "still",
    # nouns used by the theme detector
    "porikka": "exam", "porikkha": "exam", "porikkar": "exam", "prosno": "question", "prosnopotro": "questions",
    "nombor": "marks", "kata": "scripts", "fol": "result",
    "folafol": "result", "boi": "book", "lekca": "lecture", "jontro": "equipment",
    "jontropati": "equipment", "yontropati": "equipment", "rum": "room", "kolas": "class", "pakha": "fan",
    "bati": "light", "alo": "light", "bidyut": "electricity", "somoy": "time",
    "druto": "fast", "taratari": "fast", "astey": "slowly", "babohar": "behaviour", "bebohar": "behaviour",
    "acoron": "behaviour", "kota": "talk", "kaj": "work", "bisoy": "topic", "topic": "topic",
    "odhay": "chapter", "odyay": "chapter", "syllebas": "syllabus", "silebas": "syllabus",
    "baire": "outside", "baki": "remaining",
    # function words, pronouns and particles (dropped)
    "ami": "", "amra": "", "amader": "", "amar": "", "apni": "", "apnar": "", "uni": "", "unar": "",
    "tini": "", "tar": "", "tader": "", "sir": "sir", "sirer": "sir", "madam": "madam", "mam": "madam",
    "er": "", "ta": "", "ti": "", "gula": "", "guli": "", "gulo": "", "der": "", "ra": "", "ke": "",
    "e": "", "te": "", "o": "", "i": "", "to": "", "tu": "", "je": "", "ja": "", "ki": "", "keno": "why",
    "kemon": "how", "jonno": "for", "jono": "for", "teke": "from", "diye": "with", "sate": "with",
    "kace": "near", "moddhe": "in", "modde": "in", "upor": "on", "niye": "about", "kintu": "but",
    "tobe": "but", "ar": "and", "ebong": "and", "abar": "again", "sudu": "only", "sob": "all",
    "sobai": "everyone", "kono": "any", "kicu": "anything", "kicui": "anything", "eta": "", "oita": "",
    "ota": "", "ei": "", "oi": "", "se": "", "sei": "", "tai": "so", "mane": "means", "jemon": "such",
    "moto": "", "din": "day", "dine": "day", "majhe": "sometimes",
    "majemadhe": "sometimes", "maje": "sometimes", "sompurno": "completely", "pura": "whole",
    "ekta": "a", "duita": "two", "ekhon": "now", "kokhono": "ever", "kokono": "ever", "sobsomoy": "always", "praye": "often",
    "prai": "often", "hoyto": "maybe", "boro": "big", "coto": "small", "lomba": "long",
    "accha": "ok", "aca": "ok",
}

# Banglish negators that come AFTER the word they negate ("valo na" = "not good").
POST_NEGATORS = {"na", "nah", "ni", "noi", "nai", "nei", "nae"}
EXISTENTIAL_NEGATORS = {"nai", "nei", "nae"}   # "there is no ..."

# Phrases rewritten on the raw text before word-by-word glossing.
BANGLISH_PHRASES = [
    (r"\b(?:valo|bhalo|vallo|bhallo)\s+(?:lage|lagse|lagche|lagchhe|lagsey|laglo|lagto|lagbe)\b", " like "),
    (r"\bkaj\s+kore\s+(?:na|nah)\b", " not_working "),
    (r"\b(?:nosto|noshto)\b", " broken "),
    (r"\bmathar\s+upor\s+diye\b", " over_head "),
    (r"\b(?:thik|tik)\s*(?:moto|vabe|bhabe)\b", " properly "),
    (r"\b(?:valo|bhalo)\s*(?:moto|vabe|bhabe)\b", " properly "),
    # conditional "-le valo hoy/hoto" = "it would be good if ..." (dile, nile, korle, thakle, hole)
    (r"\b[a-z]+le\s+(?:aro\s+|onek\s+|khub\s+)?(?:valo|bhalo)(?:\s+(?:hoy|hoi|hoto|hobe|hoito|hoyto|hoy\s+na))?\b", " suggest_if "),
    (r"\b(?:thik|tik)\s+(?:somoy|shomoy)\b", " on_time "),
    (r"\b(?:onek|khub|beshi|besi)\s+(?:druto|taratari|fast)\b", " too_fast "),
    (r"\b(?:time|somoy|shomoy)\s+(?:moto|mto)\b", " on_time "),
    (r"\bclass\s+(?:hoy|hoi|ney|nen|ne|nay|nei)\s+(?:na|nah)\b", " irregular class "),
    (r"\b(?:ashen|asen|ashe|ase|ashten|asten)\s+(?:na|nah)\b", " absent "),
]

# Bangla script (basic coverage) -> English gloss
BANGLA_SCRIPT_GLOSS = {
    "ভালো": "good", "ভাল": "good", "খারাপ": "bad", "অনেক": "very", "খুব": "very", "সুন্দর": "nice",
    "দারুণ": "great", "অসাধারণ": "excellent", "বুঝি": "understand", "বুঝতে": "understand",
    "বোঝা": "understanding", "বোঝান": "explains", "বুঝান": "explains", "পারি": "can", "পড়ান": "teaches",
    "স্যার": "sir", "ম্যাডাম": "madam", "ক্লাস": "class", "ল্যাব": "lab", "পরীক্ষা": "exam",
    "প্রশ্ন": "question", "সমস্যা": "problem", "কঠিন": "difficult", "সহজ": "easy", "ধন্যবাদ": "thanks",
    "বিরক্তিকর": "boring", "দেরি": "late", "সময়": "time", "দ্রুত": "fast", "কম": "insufficient",
    "বেশি": "too", "আরও": "more", "ও": "", "এর": "", "আমি": "", "আমরা": "", "উনি": "", "তিনি": "",
    "কিন্তু": "but", "এবং": "and", "আর": "and", "করেন": "does", "দেন": "gives", "হয়": "happens",
    "আছে": "is", "যন্ত্রপাতি": "equipment", "প্রজেক্টর": "projector", "উপকারী": "helpful",
    "কিছু": "anything", "কোনো": "any", "কোন": "any", "মজা": "fun", "মজার": "fun", "পুরনো": "outdated",
}
BANGLA_POST_NEGATORS = {"না": "na", "নাই": "nai", "নেই": "nei", "নয়": "noi", "নি": "ni"}

# Words that are always read as Banglish even if an English word has the same spelling.
BANGLISH_PRIORITY = {"ache", "ace", "pore", "kom", "mane", "na", "nai", "nei", "noy", "valo", "hoy", "ar",
                     "sob", "shob"}

# Strong Banglish markers used for language identification.
BANGLISH_MARKERS = {
    "valo", "karap", "onek", "kub", "ekdom", "bujhi", "buji", "bujte", "bujai", "bujay", "bujan",
    "poran", "porai", "poray", "kore", "koren", "hoy", "hoi", "ace", "ache", "na", "nai", "nei", "noi",
    "kintu", "amra", "ami", "amader", "uni", "apni", "er", "gula", "guli", "kono", "kicu",
    "jonno", "teke", "diye", "sate", "ar", "ebong", "tobe", "dey", "den", "asen", "lage", "pari",
    "dorkar", "ucit", "aro", "beshi", "besi", "ektu", "kom", "somoy", "porikka", "porikkha", "moja",
    "darun", "jos", "sundor", "kotin", "sohoj", "hole", "hoto", "hobe", "pore", "ta", "ke", "te",
}

# Profanity / abuse lexicon (lowercase, canonicalised by moderation.normalise).
# Category "severe": vulgar words and slurs; "insult": name-calling aimed at a person.
ABUSE_LEXICON = {
    # English
    "fuck": "severe", "fucking": "severe", "fucker": "severe", "fucked": "severe", "motherfucker": "severe",
    "shit": "severe", "shitty": "severe", "bullshit": "severe", "bitch": "severe", "bastard": "severe",
    "asshole": "severe", "ass": "severe", "dickhead": "severe", "cunt": "severe", "whore": "severe",
    "slut": "severe", "retard": "severe", "retarded": "severe", "wtf": "severe", "stfu": "severe",
    "idiot": "insult", "idiotic": "insult", "stupid": "insult", "moron": "insult", "dumb": "insult",
    "jerk": "insult", "scum": "insult", "loser": "insult", "imbecile": "insult",
    # Banglish (romanised)
    "bal": "severe", "baal": "severe", "bokachoda": "severe", "bokacoda": "severe", "choda": "severe",
    "chod": "severe", "chudi": "severe", "chudir": "severe", "cudi": "severe", "khanki": "severe",
    "kanki": "severe", "magi": "severe", "harami": "severe", "haramjada": "severe", "haramzada": "severe",
    "shala": "severe", "sala": "severe", "shuor": "severe", "suor": "severe", "kuttar": "severe",
    "gadha": "insult", "gada": "insult", "chagol": "insult", "chagal": "insult",
    "beyadob": "insult", "pagla": "insult", "abal": "insult", "abul": "insult", "fokinni": "insult",
    # Bangla script
    "বাল": "severe", "চোদা": "severe", "খানকি": "severe", "মাগি": "severe", "হারামি": "severe",
    "হারামজাদা": "severe", "শালা": "severe", "শুয়োর": "severe", "কুত্তার": "severe",
    "গাধা": "insult", "ছাগল": "insult", "বোকা": "insult", "বেয়াদব": "insult",
}
# Prefix entries: any word starting with these is abusive (e.g. "fuuuck", "fuckers").
ABUSE_PREFIXES = {"fuck": "severe", "motherfuck": "severe", "bullshit": "severe", "bokachod": "severe",
                  "chudi": "severe", "haramjad": "severe", "haramzad": "severe", "khanki": "severe"}
# Words that look like abuse after normalisation but are ordinary words.
ABUSE_SAFE_WORDS = {"ball", "balls", "bass", "class", "pass", "mass", "glass", "grass", "assignment",
                    "assess", "assessment", "salad", "scrap", "shall", "assist", "assistant", "classes",
                    "passed", "balance", "global", "verbal", "signal", "bald"}
