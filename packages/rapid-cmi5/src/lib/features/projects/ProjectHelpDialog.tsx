import { Box } from '@mui/material';
import { ModalDialog } from '@rapid-cmi5/ui';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export type HelpTopic = 'open' | 'clone';

const help: Record<HelpTopic, { title: string; content: string }> = {
  clone: {
    title: 'Clone',
    content: `Clone a remote Git repository over HTTPS.

#### Steps

1. Enter the repository URL. It starts with https://
2. If the server asks you to sign in, enter your user name and a personal access token
3. Enter a name for the project. In the browser, you then choose the folder to save it in. The desktop app saves it in your RapidCMI5 folder

If the repository is already on this computer, use **Open folder** instead.

#### Personal access token

- **GitHub:** Settings → Developer settings → Personal access tokens
- **GitLab:** Preferences → Access Tokens
- The token needs the \`repo\` or \`read_repository\` permission`,
  },
  open: {
    title: 'Open folder',
    content: `Open a project folder that is already on this computer, for example one you cloned with another Git program.

#### What the folder needs

- A \`.rapid-git\` folder (browser) or a \`.git\` folder (desktop app)
- In the desktop app, a place directly inside your RapidCMI5 folder

#### Browser and desktop keep separate histories

Browser projects use \`.rapid-git\`. The desktop app uses standard \`.git\`. Opening an existing desktop repository in the browser copies its Git history, staging state and configuration into \`.rapid-git\` once. After that, browser and desktop Git history and settings are independent. Use push and pull to share commits through your remote.

Chromium blocks browsers from creating \`.git\` and restricts writes inside it, which is why browser projects use the other folder name. When you open an older \`.git\` project in the browser, review the warning and choose **Copy and Open** to make the one-time copy, or **Cancel** to leave it unchanged.

#### Open a browser project on desktop

1. Close the project in the browser
2. Back up the entire folder, including hidden files
3. Rename \`.rapid-git\` to \`.git\` in your file manager. Only rename when no \`.git\` folder exists

You can also push your browser commits and clone the remote into a separate desktop folder. Hooks and submodules are not supported in the browser.`,
  },
};

export function ProjectHelpDialog({
  topic,
  onClose,
}: {
  topic: HelpTopic;
  onClose: () => void;
}) {
  const { title, content } = help[topic];
  return (
    <ModalDialog
      testId="project-help-dialog"
      title={title}
      buttons={['Close']}
      dialogProps={{ open: true, onClose, fullWidth: true }}
      handleAction={onClose}
    >
      <Box
        // The text can be longer than the window, so the keyboard has to reach it to scroll.
        tabIndex={0}
        role="region"
        aria-label={`Help for ${title}`}
        sx={{
          px: 3,
          typography: 'body2',
          overflow: 'auto',
          overflowWrap: 'anywhere',
          '& h4': { typography: 'subtitle1', mt: 2, mb: 0.5 },
          '& ul, & ol': { my: 1, pl: 3 },
        }}
      >
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
      </Box>
    </ModalDialog>
  );
}
