import Grid from '@mui/material/Grid2';

import { Stack } from '@mui/material';

import { useEffect, useState } from 'react';
import { UseFormReturn, useWatch } from 'react-hook-form';
import { Download } from 'lucide-react';

import download from 'js-file-download';

import { FormStateType } from '../types/form';
import FormControlTextField from './FormControlTextField';
import FormFieldArray, { tFormFieldRendererProps } from './FormFieldArray';
import FileUpload from '../inputs/file-upload/FileUpload';
import { FormCrudType } from '../redux/utils/types';
import { ToolbarButton } from '../inputs/buttons/ToolButton';
import { useToaster } from '../utility/useToaster';

type tFormFieldArrayProps = {
  arrayFieldName: string;
  crudType: FormCrudType;
  downloadHandler: (fileData: any) => any;
  formMethods: UseFormReturn;
  formState: FormStateType;
  testId?: string;
  uploadHandler?: (file: File) => Promise<string>;
};

/**
 * FileFormFieldArray is a React Component that allows users to upload multiple files
 * display files in a list
 * and display download icon button
 * @param param0
 * @returns
 */
export function FileFormFieldArray({
  arrayFieldName,
  crudType,
  downloadHandler,
  formMethods,
  formState,
  testId,
  uploadHandler,
}: tFormFieldArrayProps) {
  const { control, getValues, setValue } = formMethods;
  const { errors } = formState;
  const files = useWatch({ control, name: arrayFieldName });

  const displayToaster = useToaster();
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadBlob, setDownloadBlobData] = useState<any>(null);
  const [downloadFileData, setDownloadFileData] = useState<any>(null);

  /**
   * Retrieves blob data
   * @param fieldName
   */
  const triggerDownload = async (fieldName: string) => {
    const theFileData = getValues(fieldName);
    setDownloadFileData(theFileData);
    const blobData = await downloadHandler(theFileData);
    if (blobData) {
      setIsDownloading(false);
      setDownloadBlobData(blobData);
    }
  };

  //UE listens for a download blob and triggers downloading to local machine
  useEffect(() => {
    if (!isDownloading && downloadBlob) {
      setIsDownloading(true);
      download(downloadBlob, downloadFileData.name);
      displayToaster({
        message: 'Saving file to downloads...',
        severity: 'warning',
      });
    }
  }, [isDownloading, downloadBlob, displayToaster, downloadFileData?.name]);

  return (
    <>
      {crudType !== FormCrudType.preview && (
        <Grid size={12}>
          <FileUpload
            buttonTitle="Choose file"
            allowDrop={crudType === FormCrudType.edit}
            sxProps={{
              borderStyle: 'dashed',
              borderColor: 'divider',
              width: '100%',
            }}
            noFileSelectedMessage=""
            enabled={crudType !== FormCrudType.view}
            fileTypes={'*'}
            onFileSelected={async (file) => {
              let path = file.name;
              if (uploadHandler) {
                try {
                  const savedPath = await uploadHandler(file);
                  const savedName = savedPath && savedPath.split('/').pop();
                  if (!savedName) return;
                  path = savedName;
                } catch {
                  displayToaster({
                    severity: 'error',
                    message: `Failed to upload ${file.name}. Please try again.`,
                  });
                  return;
                }
              }
              // The list below shows a new file only when the form value changes.
              setValue(
                arrayFieldName,
                [
                  ...(getValues(arrayFieldName) ?? []),
                  { name: file.name, path, type: file.type },
                ],
                { shouldDirty: true, shouldTouch: true, shouldValidate: true },
              );
            }}
            testId={testId}
          />
        </Grid>
      )}
      <Grid size={12}>
        <FormFieldArray
          allowAdd={false}
          showItemNumber={false}
          deleteTooltip={(index) => {
            const name = files?.[index]?.name;
            return typeof name === 'string' && name.trim()
              ? `Remove ${name}`
              : `Remove file ${index + 1}`;
          }}
          noneFoundMessage={
            crudType === FormCrudType.edit
              ? 'Choose a file for learners to download.'
              : 'No files to download.'
          }
          arrayFieldName={arrayFieldName}
          arrayRenderItem={(props: tFormFieldRendererProps) => (
            <Stack sx={{ minWidth: 0, flex: '1 1 50%' }}>
              <FormControlTextField
                control={control}
                name={`${props.indexedArrayField}.name`}
                label="File name"
                readOnly={crudType === FormCrudType.view}
              />
            </Stack>
          )}
          arrayRenderAction={(props) => (
            <ToolbarButton
              label="Download"
              Icon={Download}
              size="small"
              name={'download button ' + props.rowIndex}
              onClick={(event) => {
                event.stopPropagation();
                triggerDownload(props.indexedArrayField);
              }}
            />
          )}
          defaultValues={''}
          errors={errors}
          formMethods={formMethods}
          isExpandable={false}
          isVisibleDeleteAll={false}
          isVisibleAdd={false}
          title=""
          readOnly={
            crudType === FormCrudType.view || crudType === FormCrudType.preview
          }
          width="100%"
        />
      </Grid>
    </>
  );
}
