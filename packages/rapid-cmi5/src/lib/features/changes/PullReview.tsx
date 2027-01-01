import {
  Alert,
  Box,
  Button,
  ButtonBase,
  FormControl,
  FormControlLabel,
  Link,
  List,
  ListItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  type ReactNode,
  useContext,
  useEffect,
  type Ref,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { emailProblem } from '@rapid-cmi5/cmi5-build-common';
import { visuallyHidden } from '@mui/utils';
import { ChangesPanelContext } from './ChangesPanelContext';
import { storedAuthor } from './storedAuthor';
import { reviewLayout } from '@rapid-cmi5/ui';
import { AuthorError } from '../../services/course/authorError';
import { errorMessage } from '../../services/git/gitErrors';
import { outdatedReviewMessage } from '../../services/git/pullMessages';
import {
  type Choice,
  type Decision,
  isAnswers,
  type Question as Item,
  type ReviewState,
} from '../../services/git/pullReview';
import { settingLines } from '../../services/git/projectChanges';
import { GitContext } from '../../state/session/GitContext';
import { SlideComparison } from './SlideComparison';
import { SlidePicture } from './SlidePicture';
import type { ReadFile } from './useComparison';

type Open = Extract<ReviewState, { status: 'open' | 'halfway' }>;
type Commits = Open['commits'];
type Side = keyof Commits;
type Shown = Pick<
  NonNullable<Item['mine']>,
  'kind' | 'path' | 'size' | 'text'
> & { title?: string };

const sideNames: Record<Side, string> = {
  base: 'Original',
  mine: 'Your version',
  theirs: "Teammate's version",
};
const whoNames: Record<Choice, string> = {
  mine: 'by you',
  theirs: 'by a teammate',
  both: 'by both of you',
};
const combinedNames: Record<Open['combined'][number]['change'], string> = {
  added: 'added',
  edited: 'edited',
  removed: 'removed',
  renamed: 'renamed',
  moved: 'moved',
  order: 'put in another order',
  copied: 'added under a free name',
  quizId: 'given a quiz ID of its own',
  field: 'changed',
};

function choiceName({ mine, theirs }: Item, choice: Choice) {
  if (choice === 'both') return 'Keep both';
  if (!mine && theirs)
    return choice === 'mine' ? 'Keep it removed' : 'Use theirs';
  if (mine && !theirs)
    return choice === 'mine' ? 'Keep mine' : 'Accept removal';
  return choice === 'mine' ? 'Keep mine' : 'Use theirs';
}

/** Says what an answer takes out of the project or replaces, if anything. */
function lossesOf({ removed, replaced }: Item, choice: Choice) {
  if (choice === 'both') return '';
  const other = choice === 'mine' ? 'theirs' : 'mine';
  const whose = choice === 'mine' ? "your teammate's" : 'your';
  const nameOf = ({ kind, title, lesson }: (typeof removed)['mine'][number]) =>
    `${kind} “${title}”` +
    (kind === 'slide' && lesson ? ` of “${lesson}”` : '');
  const gone = removed[other].map(
    (slide) => nameOf(slide) + (slide.change ? ` (${slide.change})` : ''),
  );
  const edited = replaced[other].map(nameOf);
  return [
    gone.length && `Removes ${whose} ${gone.join(', ')}.`,
    edited.length && `Replaces ${whose} edits of ${edited.join(', ')}.`,
  ]
    .filter(Boolean)
    .join(' ');
}

const placeOf = ({ course, lesson }: { course?: string; lesson?: string }) =>
  [course, lesson].filter(Boolean).join(' · ');
const count = (number: number, name: string) =>
  `${number} ${name}${number === 1 ? '' : 's'}`;

// The decisions stay on this computer. They hold no text of the course.
const keyOf = ({ mine, theirs }: Commits) => `rapid-review ${mine} ${theirs}`;

function loadDecisions(commits: Commits): Decision[] {
  try {
    const found: unknown = JSON.parse(
      localStorage.getItem(keyOf(commits)) ?? '[]',
    );
    return isAnswers(found) ? found : [];
  } catch {
    return [];
  }
}

/** Keeps the decisions of a review on this device, or with null drops them. */
export function storeDecisions(commits: Commits, decisions: Decision[] | null) {
  try {
    if (decisions)
      localStorage.setItem(keyOf(commits), JSON.stringify(decisions));
    else localStorage.removeItem(keyOf(commits));
  } catch (error) {
    // The author only has to decide again after a reload.
    console.warn('Could not keep the decisions of a review', error);
  }
}

/** Two versions side by side, or below each other on a narrow screen. */
function Versions({
  files,
  renderChoice,
  afterCards,
  sides,
  steps,
  commits,
  readFile,
}: {
  steps?: HTMLElement | null;
  files: Partial<Record<Side, Shown | null>>;
  sides: [Side, Side];
  renderChoice?: (side: Side) => ReactNode;
  afterCards?: ReactNode;
  commits: Commits;
  readFile: ReadFile;
}) {
  const [one, other] = sides.map((side) => files[side]?.title);
  const isRetitled = one && other && one !== other;
  const [left, right] = sides.map((side) => {
    const file = files[side] ?? null;
    const slide = file && {
      version: commits[side],
      path: file.path,
      text: file.text ?? '',
    };
    // The title is in the course file, so the slide itself does not show it.
    const label = sideNames[side] + (isRetitled ? `: ${file?.title}` : '');
    return { label, file, slide, action: renderChoice?.(side) };
  });
  if (
    [left, right].every(
      ({ file }) => !file || (file.kind === 'slide' && file.text !== undefined),
    )
  )
    return (
      <SlideComparison
        alternatives={sides[0] === 'mine' && sides[1] === 'theirs'}
        afterCards={afterCards}
        steps={steps}
        left={left}
        right={right}
        readFile={readFile}
      />
    );
  return (
    <>
      <Box sx={reviewLayout.sides}>
        {[left, right].map(({ label, file, slide, action }) => (
          <Stack
            key={label}
            component="section"
            aria-label={label}
            sx={reviewLayout.slide}
          >
            <Typography component="p" sx={reviewLayout.caption}>
              {label}
            </Typography>
            {!file && 'Not in this version'}
            {file?.text !== undefined && (
              <Box
                component="pre"
                sx={{
                  whiteSpace: 'pre-wrap',
                  maxHeight: '24rem',
                  overflow: 'auto',
                }}
              >
                {file.kind === 'file' ? file.text : settingLines(file.text)}
              </Box>
            )}
            {file && slide && file.text === undefined && (
              <Stack spacing={1}>
                <SlidePicture
                  slide={slide}
                  readFile={readFile}
                  src={`./${file.path.split('/').pop()}`}
                  alt={file.path}
                />
                <span>{count(file.size, 'byte')}</span>
              </Stack>
            )}
            {action}
          </Stack>
        ))}
      </Box>
      {afterCards}
    </>
  );
}

/** One of several files that a decision is about. It is read once it is opened. */
function CoveredFile({
  path,
  commits,
  readFile,
}: {
  path: string;
  commits: Commits;
  readFile: ReadFile;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [files, setFiles] = useState<Record<'mine' | 'theirs', Shown | null>>();
  const [error, setError] = useState('');
  const read = async (side: 'mine' | 'theirs'): Promise<Shown | null> => {
    const bytes = await readFile(commits[side], path);
    return (
      bytes && {
        kind: path.endsWith('.md') ? 'slide' : 'file',
        path,
        size: bytes.length,
        text: bytes.includes(0) ? undefined : new TextDecoder().decode(bytes),
      }
    );
  };
  const toggle = async () => {
    setIsOpen(!isOpen);
    if (isOpen || files) return;
    setError('');
    try {
      setFiles({ mine: await read('mine'), theirs: await read('theirs') });
    } catch (reason) {
      setError(errorMessage(reason));
    }
  };
  return (
    <ListItem disableGutters sx={{ display: 'block' }}>
      <Button
        size="small"
        aria-expanded={isOpen}
        onClick={toggle}
        sx={{ textTransform: 'none', overflowWrap: 'anywhere' }}
      >
        {path}
      </Button>
      {isOpen && error && <Alert severity="error">{error}</Alert>}
      {isOpen && files && (
        <Versions
          files={files}
          sides={['mine', 'theirs']}
          commits={commits}
          readFile={readFile}
        />
      )}
    </ListItem>
  );
}

function Question({
  heading,
  next,
  item,
  choice,
  isOff,
  commits,
  onChoose,
}: {
  item: Item;
  heading: Ref<HTMLHeadingElement>;
  next: ReactNode;
  choice?: Choice;
  isOff: boolean;
  commits: Commits;
  onChoose: (choice: Choice) => void;
}) {
  const { readVersion } = useContext(GitContext);
  const [isOriginalShown, setIsOriginalShown] = useState(false);
  const [steps, setSteps] = useState<HTMLElement | null>(null);

  const paths = [
    ...new Set([...(item.covers?.mine ?? []), ...(item.covers?.theirs ?? [])]),
  ];
  // The folder of a lesson has nothing to show beside its files.
  const covered = paths.filter(
    (path) => !paths.some((other) => other.startsWith(`${path}/`)),
  );
  // Settings that are the same say nothing beside the files.
  const isShown =
    !covered.length || !item.mine || item.mine.text !== item.theirs?.text;
  const shared = { files: item, commits, readFile: readVersion };
  const inlineChoice = isShown && !!(item.mine || item.theirs);
  const optionControl = (option: Choice) => {
    if (!item.options.includes(option)) return null;
    const losses = lossesOf(item, option);
    return (
      <FormControlLabel
        key={option}
        value={option}
        control={<Radio />}
        sx={{
          ...reviewLayout.option,
          ...(option !== 'both' && { mt: 'auto' }),
        }}
        label={
          <>
            {choiceName(item, option)}
            {option === 'both' && item.kind === 'slide' && ', yours first'}
            {losses && (
              <Typography variant="body2" color="text.secondary">
                {losses}
              </Typography>
            )}
          </>
        }
      />
    );
  };
  const controls = (
    <Stack
      gap={1.5}
      sx={{ mt: 1.5, ...(inlineChoice && reviewLayout.besideSides) }}
    >
      {optionControl('both')}
      <Box sx={{ alignSelf: 'flex-end' }}>{next}</Box>
    </Stack>
  );
  const choose = (
    <FormControl disabled={isOff} fullWidth>
      <RadioGroup
        aria-label={item.title}
        value={choice ?? ''}
        sx={{ flexWrap: 'nowrap', ...(!inlineChoice && { gap: 1 }) }}
        onChange={(_, value) => {
          const chosen = item.options.find((option) => option === value);
          if (chosen) onChoose(chosen);
        }}
      >
        {inlineChoice ? (
          <Versions
            {...shared}
            sides={['mine', 'theirs']}
            steps={steps}
            afterCards={controls}
            renderChoice={(side) =>
              side === 'base' ? null : optionControl(side)
            }
          />
        ) : (
          <>
            {item.options
              .filter((option) => option !== 'both')
              .map(optionControl)}
            {controls}
          </>
        )}
      </RadioGroup>
    </FormControl>
  );
  return (
    <>
      <Box sx={{ ...reviewLayout.header, ...reviewLayout.fixedHeader }}>
        <Typography
          component="h1"
          sx={reviewLayout.title}
          ref={heading}
          tabIndex={-1}
        >
          {item.title}
        </Typography>
        <Box component="span" ref={setSteps} sx={{ display: 'contents' }} />
        {isShown && item.base && (
          <Button
            variant="outlined"
            size="small"
            aria-expanded={isOriginalShown}
            onClick={() => setIsOriginalShown(!isOriginalShown)}
          >
            View original
          </Button>
        )}
      </Box>
      <Box sx={visuallyHidden}>{placeOf(item)}</Box>
      {item.warning && (
        <Box sx={reviewLayout.reviewBody}>
          <Alert severity="warning">{item.warning}</Alert>
        </Box>
      )}
      {isShown && item.base && isOriginalShown && (
        <Box sx={reviewLayout.original}>
          <Versions {...shared} sides={['base', 'mine']} />
        </Box>
      )}
      {inlineChoice && choose}
      {!!covered.length && (
        <Box sx={reviewLayout.reviewBody}>
          <Typography variant="body2">
            This decision is about all of these files:
          </Typography>
          <List dense>
            {covered.map((path) => (
              <CoveredFile
                key={path}
                path={path}
                commits={commits}
                readFile={readVersion}
              />
            ))}
          </List>
        </Box>
      )}
      {!inlineChoice && <Box sx={reviewLayout.reviewBody}>{choose}</Box>}
    </>
  );
}

/** Lets the author decide what a pull does with changes on both sides. */
export function PullReview({
  isOff,
  panel,
}: {
  isOff: boolean;
  panel?: HTMLDivElement | null;
}) {
  const { pullReview } = useContext(GitContext);
  if (pullReview.status === 'none') return null;
  const key =
    'commits' in pullReview ? keyOf(pullReview.commits) : pullReview.status;
  return <Review key={key} found={pullReview} isOff={isOff} panel={panel} />;
}

function Review({
  found,
  panel,
  isOff,
}: {
  panel?: HTMLDivElement | null;
  found: Exclude<ReviewState, { status: 'none' }>;
  isOff: boolean;
}) {
  const {
    currentGitConfig,
    handleApplyReview,
    handleEndReview,
    handlePutBackReview,
    handleReadReview,
  } = useContext(GitContext);
  const frame = useContext(ChangesPanelContext);
  const [decisions, setDecisions] = useState<Decision[]>(() =>
    'commits' in found ? loadDecisions(found.commits) : [],
  );
  const [state, setState] = useState(found);
  const [readFor, setReadFor] = useState<Decision[]>();
  const [step, setStep] = useState<number | null>(null);
  const [isEnding, setIsEnding] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState(currentGitConfig.authorName ?? '');
  const [email, setEmail] = useState(currentGitConfig.authorEmail ?? '');
  const isRunning = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const wasDeciding = useRef(false);
  const setPosition = frame?.setReviewPosition;
  const total = state.status === 'open' ? state.items.length : 0;
  const position =
    step !== null && state.status === 'open'
      ? step < total
        ? step + 1 + ' of ' + total
        : 'Final review'
      : '';
  useEffect(() => {
    setPosition?.(position);
    return () => setPosition?.('');
  }, [setPosition, position]);

  useEffect(() => {
    let isWanted = true;
    handleReadReview(decisions).then(
      (next) => {
        if (!isWanted || next.status === 'none') return;
        setState(next);
        setReadFor(decisions);
      },
      (reason: unknown) => {
        if (!isWanted) return;
        setReadFor(undefined);
        setError(errorMessage(reason));
      },
    );
    return () => {
      isWanted = false;
    };
  }, [decisions, found, handleReadReview]);

  useEffect(() => {
    if (step !== null) heading.current?.focus();
    else if (wasDeciding.current) start.current?.focus();
    wasDeciding.current = step !== null;
  }, [step]);

  const run = async (work: () => Promise<unknown>) => {
    if (isRunning.current) return;
    isRunning.current = true;
    setIsBusy(true);
    setError('');
    try {
      await work();
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      isRunning.current = false;
      setIsBusy(false);
    }
  };
  const button = (
    text: string,
    onClick: () => void,
    canClick = true,
    variant: 'contained' | 'outlined' = 'outlined',
    ref?: Ref<HTMLButtonElement>,
  ) => (
    <Button
      ref={ref}
      variant={variant}
      size="small"
      disabled={isOff || !canClick}
      aria-disabled={isBusy || isOff || !canClick}
      className={isBusy ? 'Mui-disabled' : undefined}
      onClick={isBusy ? undefined : onClick}
    >
      {text}
    </Button>
  );
  const row = (children: ReactNode) => (
    <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap' }}>
      {children}
    </Stack>
  );
  const putBack = () =>
    run(async () => {
      await handlePutBackReview();
      setStep(null);
    });
  const end = () =>
    run(async () => {
      await handleEndReview();
      if ('commits' in state) storeDecisions(state.commits, null);
    });
  const problem = error && <Alert severity="error">{error}</Alert>;
  const ending = isEnding ? (
    <Alert severity="warning">
      <Stack spacing={1}>
        <span>
          End the pull? Your files stay as they are, and your decisions are
          dropped. You can pull again later.
        </span>
        {row(
          <>
            {button('End the pull', end)}
            {button('Keep the review', () => setIsEnding(false))}
          </>,
        )}
      </Stack>
    </Alert>
  ) : (
    <Box>{button('End the pull', () => setIsEnding(true))}</Box>
  );

  const notice = (text: string, actions: ReactNode) => (
    <Stack spacing={1} sx={reviewLayout.reviewBody}>
      <Alert severity="warning">{text}</Alert>
      {problem}
      {actions}
    </Stack>
  );

  if (state.status === 'outdated')
    return state.isHalfway
      ? notice(
          'Another program made commits while your decisions were being applied. Go back to the files of the last commit, then pull again.',
          row(button('Go back to the last commit', putBack)),
        )
      : notice(outdatedReviewMessage, row(button('Close the review', end)));
  if (state.status === 'unreadable') {
    if (state.reason === 'note')
      return notice(
        'A pull was started, but its note cannot be read any more. End the pull, then pull again.',
        ending,
      );
    const start = "The teammate's version can't be read any more";
    return state.isHalfway
      ? notice(
          `${start}, and some files were written already. Go back to your version, end the pull, then pull again.`,
          row(button('Go back to my version', putBack)),
        )
      : notice(`${start}. End the pull, then pull again.`, ending);
  }

  const { items, combined, commits, refusals } = state;
  const choiceOf = ({ id }: Item) =>
    decisions.find((decision) => decision.id === id)?.choice;
  const choose = (id: string, choice: Choice) => {
    const next = [
      ...decisions.filter((decision) => decision.id !== id),
      { id, choice },
    ];
    storeDecisions(commits, next);
    setDecisions(next);
  };
  const isChecked = readFor === decisions;
  const stored = storedAuthor(currentGitConfig);
  const author = stored ?? { name: name.trim(), email: email.trim() };
  const hasAuthor = !!author.name && !!author.email;
  const authorFields =
    !stored &&
    (
      [
        ['Author Name', name, setName],
        ['Email', email, setEmail],
      ] as const
    ).map(([label, value, change]) => (
      <TextField
        key={label}
        size="small"
        label={label}
        value={value}
        onChange={({ target }) => change(target.value)}
      />
    ));
  const apply = () =>
    run(async () => {
      if (state.status !== 'halfway' || !state.isCommitted) {
        const problem = emailProblem(author.email);
        if (problem) throw new AuthorError(problem);
      }
      await handleApplyReview({
        commits,
        decisions,
        author,
      });
      storeDecisions(commits, null);
    });

  if (state.status === 'halfway')
    return notice(
      state.isCommitted
        ? 'Not finished. The commit is made, but Git does not list its files yet.'
        : 'Not finished. Some files already hold the result of your decisions.',
      <>
        {!state.isCommitted && authorFields}
        {row(
          <>
            {button('Apply again', apply, state.isCommitted || hasAuthor)}
            {!state.isCommitted && button('Go back to my version', putBack)}
          </>,
        )}
      </>,
    );

  const refused = refusals.map((message) => (
    <Alert key={message} severity="error">
      {message}
    </Alert>
  ));
  const decided = items.filter(choiceOf).length;
  const progress = `${decided} of ${items.length} decided`;
  if (step === null)
    return (
      <Stack spacing={1} sx={reviewLayout.reviewBody}>
        <Alert severity="info">
          You and a teammate changed the same content. Your files are as you
          left them. {!!items.length && `${progress}.`}
        </Alert>
        {refused}
        {problem}
        {row(
          button(
            items.length
              ? `Review ${count(items.length, 'decision')}`
              : 'Review the result',
            () => {
              const first = items.findIndex((item) => !choiceOf(item));
              setStep(first < 0 ? items.length : first);
            },
            true,
            'outlined',
            start,
          ),
        )}
        {ending}
      </Stack>
    );

  const at = Math.min(step, items.length);
  const item = items.at(at);

  return (
    <>
      {panel &&
        createPortal(
          <Stack sx={{ height: '100%' }}>
            <List disablePadding sx={{ flex: 1, overflowY: 'auto' }}>
              {items.map((each, index) => {
                const choice = choiceOf(each);
                return (
                  <ListItem
                    key={each.id}
                    disablePadding
                    sx={{ display: 'flex', flexWrap: 'wrap' }}
                  >
                    {each.lesson &&
                      each.lesson !== items[index - 1]?.lesson && (
                        <Typography component="h4" sx={reviewLayout.label}>
                          {each.lesson}
                        </Typography>
                      )}
                    <ButtonBase
                      sx={reviewLayout.row}
                      aria-current={index === at ? 'step' : undefined}
                      disabled={isOff || isBusy}
                      onClick={() => {
                        setStep(index);
                        frame?.showEditor();
                      }}
                    >
                      <span>{each.title}</span>
                      <Typography component="span" variant="caption">
                        {choice
                          ? { mine: 'Yours', theirs: 'Theirs', both: 'Both' }[
                              choice
                            ]
                          : 'Decide'}
                      </Typography>
                    </ButtonBase>
                  </ListItem>
                );
              })}
            </List>
            <Stack
              spacing={1}
              data-covers={frame?.covers}
              sx={reviewLayout.footer}
            >
              {item && (
                <Button
                  variant="contained"
                  disabled={isOff || isBusy || decided !== items.length}
                  onClick={() => {
                    setStep(items.length);
                    frame?.showEditor();
                  }}
                >
                  Review decisions
                </Button>
              )}
              <Link
                component="button"
                variant="body2"
                disabled={isOff || isBusy}
                onClick={() => {
                  setStep(null);
                  frame?.showEditor();
                }}
              >
                Finish later
              </Link>
            </Stack>
          </Stack>,
          panel,
        )}
      <Typography role="status" sx={visuallyHidden}>
        {progress}
      </Typography>
      {item ? (
        <Question
          heading={heading}
          next={button('Next', () => setStep(at + 1), !!choiceOf(item))}
          key={item.id}
          item={item}
          choice={choiceOf(item)}
          isOff={isOff || isBusy}
          commits={commits}
          onChoose={(choice) => choose(item.id, choice)}
        />
      ) : (
        <>
          <Box sx={{ ...reviewLayout.header, ...reviewLayout.fixedHeader }}>
            <Typography
              ref={heading}
              tabIndex={-1}
              component="h1"
              sx={reviewLayout.title}
            >
              Final review
            </Typography>
          </Box>
          <Stack spacing={2} sx={reviewLayout.reviewBody}>
            <List dense aria-label="Your decisions">
              {items.map((each, index) => {
                const choice = choiceOf(each);
                return (
                  <ListItem key={each.id} disableGutters>
                    <Box sx={{ flex: 1, overflowWrap: 'anywhere' }}>
                      {each.title}:{' '}
                      {choice ? choiceName(each, choice) : 'not decided'}
                    </Box>
                    <Button
                      size="small"
                      aria-label={`Change ${each.title}`}
                      onClick={() => setStep(index)}
                    >
                      Change
                    </Button>
                  </ListItem>
                );
              })}
            </List>
            {!!combined.length && (
              <Box>
                <Typography variant="body2">
                  Combined without a question:
                </Typography>
                <List dense aria-label="Combined without a question">
                  {combined.map((each, index) => (
                    <ListItem key={index} disableGutters>
                      {[
                        placeOf(each),
                        `${each.title}: ${combinedNames[each.change]} ${whoNames[each.side]}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </ListItem>
                  ))}
                </List>
              </Box>
            )}
            {refused}
            {authorFields}
            <Typography variant="body2">
              Apply also makes the commit. Pushing it stays a step of its own.
            </Typography>
          </Stack>
        </>
      )}
      <Stack spacing={2} sx={reviewLayout.reviewBody}>
        {problem}
        {row(
          <>
            {at > 0 && button('Back', () => setStep(at - 1))}
            {!item &&
              button(
                'Apply decisions',
                apply,
                isChecked && state.isReady && hasAuthor,
                'contained',
              )}
            {!panel && button('Finish later', () => setStep(null))}
          </>,
        )}
        {!item && !!refusals.length && ending}
      </Stack>
    </>
  );
}
