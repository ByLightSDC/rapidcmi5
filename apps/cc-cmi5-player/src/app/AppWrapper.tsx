import App from './app';
import { Provider } from 'react-redux';
import { store } from './redux/store';
import { StrictMode } from 'react';
import { QueryClient, QueryClientProvider } from 'react-query';
import Auth from './Auth';
import {
  AppTextEditor,
  TextEditorContext,
  type TextEditorProps,
} from '@rapid-cmi5/ui';

declare const __webpack_public_path__: string;

function PlayerTextEditor(props: TextEditorProps) {
  return <AppTextEditor {...props} playerBase={__webpack_public_path__} />;
}

export default function AppWrapper() {
  const queryClient = new QueryClient();

  return (
    <Provider store={store}>
      <Auth>
        <StrictMode>
          <QueryClientProvider client={queryClient}>
            <TextEditorContext.Provider value={PlayerTextEditor}>
              <App />
            </TextEditorContext.Provider>
          </QueryClientProvider>
        </StrictMode>
      </Auth>
    </Provider>
  );
}
