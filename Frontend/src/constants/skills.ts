/**
 * Canonical catalog of recognized technical, product, design, and business skills.
 * Used for typeahead suggestions and validation so random words or people's names
 * cannot be saved as skills.
 */
export const CANONICAL_SKILLS: readonly string[] = [
  // Programming Languages
  'Python',
  'JavaScript',
  'TypeScript',
  'Java',
  'C',
  'C++',
  'C#',
  'Go',
  'Rust',
  'Kotlin',
  'Swift',
  'Dart',
  'Ruby',
  'PHP',
  'R',
  'Scala',
  'MATLAB',
  'SQL',
  'Bash',
  'HTML',
  'CSS',

  // Web, Mobile & Frameworks
  'React',
  'React Native',
  'Next.js',
  'Vue.js',
  'Angular',
  'Svelte',
  'Node.js',
  'Express.js',
  'Django',
  'Flask',
  'FastAPI',
  'Spring Boot',
  'Flutter',
  'Android Development',
  'iOS Development',
  'Tailwind CSS',
  'GraphQL',
  'REST API',
  'WebSockets',
  'Web Development',
  'Frontend Development',
  'Backend Development',
  'Full Stack Development',
  'Mobile Development',
  'Software Engineering',
  'System Design',
  'Microservices',
  'Data Structures & Algorithms',

  // Databases & Cloud / DevOps
  'PostgreSQL',
  'MySQL',
  'MongoDB',
  'Redis',
  'Firebase',
  'Supabase',
  'DynamoDB',
  'Prisma',
  'AWS',
  'Azure',
  'Google Cloud',
  'Cloud Computing',
  'Docker',
  'Kubernetes',
  'Terraform',
  'Linux',
  'Git',
  'CI/CD',
  'DevOps',
  'Site Reliability Engineering',
  'Nginx',
  'Serverless',

  // AI, Machine Learning & Data
  'AI/ML',
  'Machine Learning',
  'Deep Learning',
  'Generative AI',
  'LLMs',
  'Prompt Engineering',
  'NLP',
  'Computer Vision',
  'RAG',
  'LangChain',
  'PyTorch',
  'TensorFlow',
  'Scikit-learn',
  'Pandas',
  'NumPy',
  'Data Science',
  'Data Analytics',
  'Data Engineering',
  'Power BI',
  'Tableau',
  'Excel',
  'Statistics',
  'ETL',
  'Apache Spark',

  // Security, Web3, Hardware & Emerging Tech
  'Cybersecurity',
  'Ethical Hacking',
  'Penetration Testing',
  'Network Security',
  'Blockchain',
  'Web3',
  'Solidity',
  'Smart Contracts',
  'IoT',
  'Embedded Systems',
  'Robotics',
  'Hardware',
  'Arduino',
  'Raspberry Pi',
  'VLSI',
  'AutoCAD',
  'SolidWorks',
  'Unity',
  'Unreal Engine',
  'Game Development',
  'AR/VR',

  // QA & Tooling
  'QA Testing',
  'Test Automation',
  'Playwright',
  'Selenium',
  'Jest',
  'Vitest',

  // Product & Design
  'Product',
  'Product Management',
  'Product Strategy',
  'Design',
  'Product Design',
  'UI/UX Design',
  'UX Research',
  'Graphic Design',
  'Motion Design',
  'Brand Design',
  'Figma',
  'Adobe Photoshop',
  'Adobe Illustrator',
  'Wireframing',
  'Prototyping',
  'Design Systems',
  'Video Editing',

  // Startup, Growth, Marketing & Sales
  'Engineering',
  'Marketing',
  'Digital Marketing',
  'Performance Marketing',
  'Content Marketing',
  'Content Writing',
  'Copywriting',
  'SEO',
  'Social Media',
  'Public Relations',
  'Branding',
  'Growth',
  'Sales',
  'B2B Sales',
  'Enterprise Sales',
  'Business Development',
  'Partnerships',
  'Customer Success',
  'Go-to-Market',
  'Fundraising',
  'Venture Capital',
  'Angel Investing',
  'Financial Modeling',
  'Accounting',
  'Operations',
  'Project Management',
  'Agile',
  'Scrum',
  'Strategy',
  'Business Analysis',
  'Supply Chain',
  'Community',
  'Community Building',
  'Event Management',
  'HR & Recruiting',
  'Talent Acquisition',
  'Leadership',
  'Public Speaking',
  'Negotiation',
  'Legal & Compliance',
  'Research',
];

const SKILL_ALIASES: Record<string, string> = {
  py: 'Python',
  js: 'JavaScript',
  ts: 'TypeScript',
  cpp: 'C++',
  csharp: 'C#',
  golang: 'Go',
  node: 'Node.js',
  nodejs: 'Node.js',
  reactjs: 'React',
  nextjs: 'Next.js',
  vuejs: 'Vue.js',
  tailwind: 'Tailwind CSS',
  postgres: 'PostgreSQL',
  rdbms: 'SQL',
  dbms: 'SQL',
  gcp: 'Google Cloud',
  ml: 'Machine Learning',
  dl: 'Deep Learning',
  ai: 'AI/ML',
  'ai / ml': 'AI/ML',
  'artificial intelligence': 'AI/ML',
  genai: 'Generative AI',
  llm: 'LLMs',
  dsa: 'Data Structures & Algorithms',
  'ui/ux': 'UI/UX Design',
  uiux: 'UI/UX Design',
  ui: 'UI/UX Design',
  ux: 'UI/UX Design',
  pm: 'Product Management',
  qa: 'QA Testing',
  k8s: 'Kubernetes',
  cicd: 'CI/CD',
  gtm: 'Go-to-Market',
  vc: 'Venture Capital',
  pr: 'Public Relations',
  hr: 'HR & Recruiting',
  bd: 'Business Development',
  data: 'Data Analytics',
  photoshop: 'Adobe Photoshop',
  illustrator: 'Adobe Illustrator',
};

const CANONICAL_MAP = new Map<string, string>(
  CANONICAL_SKILLS.map((skill) => [skill.toLowerCase(), skill]),
);

/**
 * Resolves user input to a recognized canonical skill name (case-insensitive,
 * alias-aware), or returns `null` for non-skills such as person names or gibberish.
 */
export function resolveValidSkill(raw: string): string | null {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();
  return CANONICAL_MAP.get(lower) ?? SKILL_ALIASES[lower] ?? null;
}

/** Filters canonical skills by user input, prioritizing prefix matches. */
export function suggestSkills(query: string, existing: string[], limit = 8): string[] {
  const existingSet = new Set(existing.map((s) => s.trim().toLowerCase()));
  const q = query.trim().toLowerCase();
  if (!q) {
    return CANONICAL_SKILLS.filter((s) => !existingSet.has(s.toLowerCase())).slice(0, limit);
  }

  const aliasHit = SKILL_ALIASES[q];
  const prefixMatches: string[] = [];
  const containsMatches: string[] = [];

  for (const skill of CANONICAL_SKILLS) {
    const lower = skill.toLowerCase();
    if (existingSet.has(lower)) continue;
    if (skill === aliasHit || lower.startsWith(q)) {
      prefixMatches.push(skill);
    } else if (lower.includes(q)) {
      containsMatches.push(skill);
    }
  }

  return [...prefixMatches, ...containsMatches].slice(0, limit);
}
