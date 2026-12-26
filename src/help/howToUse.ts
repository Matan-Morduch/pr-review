// Settings › How to use: one short video per flow, in the order a new teammate needs them.
// To add a video, paste its YouTube link (Unlisted) on its line below. A flow without a link shows only its written steps.
export const VIDEO_LINKS: Record<FlowId, string> = {
  'app-in-one-minute': '',
  connect: '',
  'start-feature': '',
  'follow-build': '',
  review: '',
  merge: '',
  bug: '',
  alerts: '',
  'task-or-idea': '',
  autopilot: '',
  'test-on-demo': '',
  deploy: '',
}

export type FlowId = 'app-in-one-minute' | 'connect' | 'start-feature' | 'follow-build' | 'review' | 'merge' | 'bug' | 'alerts' | 'task-or-idea' | 'autopilot' | 'test-on-demo' | 'deploy'

export const FLOW_GROUPS = ['Start here', 'Every day', 'When you need it'] as const
export type FlowGroup = (typeof FLOW_GROUPS)[number]

export interface Flow {
  id: FlowId
  group: FlowGroup
  title: string
  summary: string
  steps: string[]
}

export const FLOWS: Flow[] = [
  {
    id: 'app-in-one-minute',
    group: 'Start here',
    title: 'The app in one minute',
    summary: 'What it does and where to look',
    steps: [
      'Software Factory does the work around your pull requests, together with Claude.',
      'You give it work: a ticket, a bug, or just an idea.',
      'Claude reads the code, asks you questions, and writes a plan. Nothing is built before you approve it.',
      'Then it builds in small pull requests, on your own machine.',
      'You read each one in small steps. Claude handles your comments.',
      'When you approve, the app merges it and checks the result on demo.',
      'You start every day on one page: Work. Each project shows what it needs from you.',
      'If nothing is under Needs you, you are done.',
    ],
  },
  {
    id: 'connect',
    group: 'Start here',
    title: 'Connect Linear, Slack and a machine',
    summary: 'Done once',
    steps: [
      'Open Settings, then Connections.',
      'Paste your Linear key. The app reads your tickets and their pull requests.',
      'Add a machine. This is where Claude works: your Mac, or a dev VM that also works at night.',
      'Press Check. The app tells you what is missing on it, and how to fix it.',
      'Under Slack, choose which channels to watch for alerts and escalations. Leave it empty to turn this off.',
      'Last, choose how much Autopilot may do. Ask me first is a good start.',
      'That is all. Open Work, and your pull requests are there.',
    ],
  },
  {
    id: 'start-feature',
    group: 'Every day',
    title: 'Start a feature from a ticket',
    summary: 'From a Linear ticket to a plan you approve',
    steps: [
      'Press New, and paste a Linear ticket.',
      'The app sees that it is a feature. You can change that here.',
      'Press Start. Claude reads the ticket, the code and the design.',
      'When something is not clear, it asks you. Pick an answer, or write your own.',
      'Not your decision? Press Ask product, and the question goes to the Slack channel of the project.',
      'Then read the plan. Comment on any line, like in a document.',
      'When it is right, press Approve and build.',
      'From here the app works, and tells you when it needs you.',
    ],
  },
  {
    id: 'follow-build',
    group: 'Every day',
    title: 'Follow a build',
    summary: 'What the page of a feature tells you',
    steps: [
      'A feature is built in parts. Each part is one small pull request, and they build on each other.',
      'The bar on top shows the phase. The line below it, Next, says what happens now, and who does it.',
      'Waiting on you lists every question and every pull request that is ready.',
      'The list below shows all parts, and which one waits for which.',
      'You can write to Claude about the whole feature on the right.',
      'If a part is stuck, it shows a red square and tells you why.',
    ],
  },
  {
    id: 'review',
    group: 'Every day',
    title: 'Review a pull request',
    summary: 'Read it in small steps, then comment',
    steps: [
      'This pull request changes 13 files. Before you read it, Claude splits it into small steps.',
      'Press Prepare the review.',
      'The steps are on the left. They start where the request comes in, and then follow the code it calls.',
      'Moved or renamed code, with no change in logic, is folded at the bottom. The app checked it, so you can skip it.',
      'Read the step on the right. When you are done, press Viewed, next step.',
      'Something is not clear? Click the plus next to the line.',
      'Write your question and press Ask now.',
      'Claude answers right there, under the line. A question never changes the code.',
      'If the code should change, write what you want on the line, and press Request a change instead.',
      'It now waits as pending. You can add more comments on other lines. Nothing is sent yet.',
      'When you have read everything, press Send review. Claude gets all your comments together and changes the code.',
      'This can take a few minutes. You can close the page. The app tells you when the replies are ready.',
      'Press Read replies to see what Claude did for each comment.',
      'Then go back to the steps. Only the parts that changed need another look.',
      'Happy with it? Open the menu, and choose Approve and merge when ready. The app merges it when its checks pass and its turn comes.',
    ],
  },
  {
    id: 'merge',
    group: 'Every day',
    title: 'Merge',
    summary: 'How the app merges, one at a time',
    steps: [
      'When you approve a pull request, it waits for its turn to merge.',
      'The app updates the branch, waits for the checks, and merges one at a time.',
      'You can follow it under Activity, Now.',
      'When it stops, a red row on Work tells you why: a conflict, a failed check, or a missing approval.',
      'Press Resolve. Claude suggests a fix, and you decide.',
      'After a merge, the next pull request in the stack is updated.',
      'The app never merges something you did not approve.',
    ],
  },
  {
    id: 'bug',
    group: 'When you need it',
    title: 'A bug from start to finish',
    summary: 'From the report to a fix that is checked on demo',
    steps: [
      'A bug comes from Linear, from a test on demo, from Slack, or you add it with New.',
      'Claude looks into it first. It changes nothing.',
      'You see what happened, the cause, and how sure Claude is.',
      'Now you choose. Fix it here, hand it to a teammate, or say it is not a bug.',
      'A fix is a normal pull request. You review it like any other.',
      'After the merge, the app checks on demo that the bug is gone.',
      'Then it moves the ticket to Ready for QA or Done, by the rule in your settings.',
    ],
  },
  {
    id: 'alerts',
    group: 'When you need it',
    title: 'Alerts from Slack',
    summary: 'Look into alerts from your channels',
    steps: [
      'The app can read your alert channels once an hour.',
      'Choose the channels in Settings, under Connections. You can add more than one.',
      'A new alert appears on Work, under Other. Escalations come first.',
      'Press Look into it. Claude reads the logs and the code, and changes nothing.',
      'Then treat it like a bug: fix it, hand it over, or close it.',
      'An alert that someone marked as done in Slack leaves the list by itself.',
    ],
  },
  {
    id: 'task-or-idea',
    group: 'When you need it',
    title: 'A small task or an idea',
    summary: 'Small work without a big plan',
    steps: [
      'Not everything needs a big plan. Press New, and write what you want in one sentence.',
      'For a task, Claude writes a short plan. You approve it, and get one pull request.',
      'For an idea, choose Just talk. Claude answers, and builds nothing.',
      'When the idea is clear, turn it into a task or a ticket with one click. You do not have to explain it again.',
    ],
  },
  {
    id: 'autopilot',
    group: 'When you need it',
    title: 'Autopilot',
    summary: 'What the app may do without asking you',
    steps: [
      'Autopilot decides what the app may do without asking you.',
      'Off means that Claude works only when you start it.',
      'Ask me first means that it finds things to do, and waits for your yes.',
      'With Recommended, it reads and checks by itself, and asks before it writes tickets, messages or code.',
      'Custom lets you choose for each action.',
      'When it asks, you can say yes once, or always for this project.',
      'Everything it did is in Activity, under History. Many things have an Undo.',
      'To stop everything, press Pause all in the sidebar.',
    ],
  },
  {
    id: 'test-on-demo',
    group: 'When you need it',
    title: 'Test on demo',
    summary: 'Claude tests your feature like a user',
    steps: [
      'Claude can test your feature on demo, like a user would.',
      'Open the menu of a project, and choose Run, then Test the feature on demo.',
      'Claude writes a test plan from the ticket, clicks through the real pages, and records a video.',
      'The report shows each test: what was done, and what happened.',
      'For a failure, you see the steps, the expected result, and a picture.',
      'Turn a real bug into a ticket with one click, or dismiss it.',
      'The test uses made-up accounts on demo. It never touches production.',
    ],
  },
  {
    id: 'deploy',
    group: 'When you need it',
    title: 'Deploy to production',
    summary: 'Set it up once, then deploy from the app',
    steps: [
      'Open Deploy. The first time, the app helps you set it up.',
      'Choose a machine, get the anchor-deployment folder there, and press Check.',
      'Now you see every commit that waits for production. Yours are on top.',
      'Press Refresh for the latest list. This only reads. It deploys nothing.',
      'To deploy, press Deploy, and read the list once more.',
      'Type the word deploy to confirm. This is real, and goes to production.',
      'During a deploy freeze the button is off.',
      'When it is done, your project says In production since, with the time.',
    ],
  },
]

const YOUTUBE = /^https:\/\/(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{6,}(?:[?&][\w=&.-]*)?$/

// Only a real YouTube address gets a Watch button: a typo never turns into a broken link.
export const videoOf = (id: FlowId, links: Readonly<Record<FlowId, string>> = VIDEO_LINKS): string | null => {
  const link = links[id].trim()
  return YOUTUBE.test(link) ? link : null
}

export const flowsIn = (group: FlowGroup): Flow[] => FLOWS.filter((flow) => flow.group === group)
