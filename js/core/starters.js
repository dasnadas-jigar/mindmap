import { createMap, createNode, textToNodes } from './model.js';
import { THEMES } from './themes.js';

const theme = (id) => THEMES.find((t) => t.id === id);

const OUTLINES = {
  brainstorm: ['Brainstorm', 'balanced', 'aurora', `
Question to solve
	Ideas
		First thought
		Opposite approach
		If budget were no limit
	Quick wins
		Possible this week
	Open questions
		Who is it for?
		What is still unknown?
	Shortlist
		Top three to test`],
  project: ['Project plan', 'balanced', 'nordic', `
Project name
	Goals
		Target outcome
		Success measure
	Milestones
		[ ] Research
		[ ] Design
		[ ] Build
		[ ] Launch
	Team
		Owner
		Contributors
		Approver
	Risks
		Dependencies
		Timeline
	Resources
		Budget
		Tools`],
  swot: ['SWOT analysis', 'balanced', 'ocean', `
SWOT analysis
	Strengths
		What we do well
		Advantages we own
	Weaknesses
		Where we fall short
		Gaps to close
	Opportunities
		Trends to use
		Unmet needs
	Threats
		Competitors
		Market changes`],
  meeting: ['Meeting notes', 'right', 'paper', `
Meeting title
	Agenda
		Topic one
		Topic two
	Discussion
		Key points
	Decisions
		What was agreed
	Action items
		[ ] Task, owner, date`],
};
export const STARTERS = [
  { id: 'blank', name: 'Blank map', build: (title) => createMap({ title: title || 'Untitled map', roots: [createNode(title || 'Main topic')] }) },
  ...Object.entries(OUTLINES).map(([id, [name, layout, t, text]]) => ({
    id, name, build: (title) => {
      const roots = textToNodes(text);
      if (title) roots[0].text = title;
      return createMap({ title: title || name, layout, theme: theme(t), roots });
    },
  })),
];

/** A short tree used for theme thumbnails. */
export function previewDoc(t, layout = 'right') {
  return createMap({ title: t.name, theme: t, layout, roots: textToNodes('Main\n\tFirst\n\t\tDetail\n\t\tMore\n\tSecond\n\tThird\n\t\tDetail') });
}

/** The editable map shown on first run. It teaches by being used. */
export function welcomeMap() {
  const doc = createMap({
    title: 'Getting started', theme: theme('nordic'),
    roots: textToNodes(`
Getting started
	Build
		Tab adds a child topic
		Enter adds a sibling
		Space edits the text
		Arrow keys move around
	Design
		Themes and templates
		Colors and shapes
		Images and backgrounds
	Plan
		[x] Create a map
		[ ] Open the command palette (Ctrl+K)
		[ ] Review the shortcuts (?)
	Save and share
		Saves automatically
		Syncs with Google Drive
		Exports to PDF, PNG and more`),
  });
  const [, design, , save] = doc.roots[0].children;
  design.children[0].note = '# Themes and templates\nOpen **Style** in the toolbar.\n\n- Pick one of ten themes\n- Change any level or a single topic\n- Save the result as a template';
  save.children[1].tags = ['Optional'];
  return doc;
}
