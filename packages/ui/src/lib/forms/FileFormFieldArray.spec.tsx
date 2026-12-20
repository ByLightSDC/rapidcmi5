import type { ComponentProps } from 'react';
import { ThemeProvider } from '@mui/material';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { FieldValues, useForm } from 'react-hook-form';
import { FormCrudType } from '../redux/utils/types';
import { lightTheme } from '../styles/muiTheme';
import { FileFormFieldArray } from './FileFormFieldArray';

jest.mock('./FormFieldArray', () => () => null);
const mockToast = jest.fn();
jest.mock('../utility/useToaster', () => ({ useToaster: () => mockToast }));

const file = new File(['content'], 'guide.pdf', { type: 'application/pdf' });

type SavedPathHandler<T extends (file: File) => Promise<string>> = T;
type UploadHandler = SavedPathHandler<
  NonNullable<ComponentProps<typeof FileFormFieldArray>['uploadHandler']>
>;

async function selectFile(uploadHandler?: UploadHandler) {
  const { result } = renderHook(() =>
    useForm<FieldValues>({ defaultValues: { files: [] } }),
  );
  render(
    <ThemeProvider theme={lightTheme}>
      <FileFormFieldArray
        arrayFieldName="files"
        crudType={FormCrudType.edit}
        downloadHandler={jest.fn()}
        formMethods={result.current}
        formState={result.current.formState}
        uploadHandler={uploadHandler}
      />
    </ThemeProvider>,
  );

  await act(async () => {
    fireEvent.change(screen.getByTestId('file-upload'), {
      target: { files: [file] },
    });
  });
  return result.current.getValues('files');
}

describe('FileFormFieldArray', () => {
  it('adds no row when the upload returns an empty path', async () => {
    const upload = jest.fn().mockResolvedValue('');
    expect(await selectFile(upload)).toEqual([]);
    expect(upload).toHaveBeenCalledWith(file);
  });

  it('uses the saved filename for the path and keeps the original name', async () => {
    const upload = async () => './Assets/Downloads/guide-1.pdf';
    expect(await selectFile(upload)).toEqual([
      { name: file.name, path: 'guide-1.pdf', type: file.type },
    ]);
  });

  it('uses the original filename without an upload handler', async () => {
    expect(await selectFile()).toEqual([
      { name: file.name, path: file.name, type: file.type },
    ]);
  });
});

it('reports a rejected upload without appending a download', async () => {
  const upload = jest.fn().mockRejectedValue(new Error('Failed'));
  expect(await selectFile(upload)).toEqual([]);
  expect(mockToast.mock.calls).toEqual([
    [
      expect.objectContaining({
        severity: 'error',
        message: expect.stringContaining('guide.pdf'),
      }),
    ],
  ]);
});
