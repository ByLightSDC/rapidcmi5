import { Download } from 'lucide-react';
import { Box, SxProps } from '@mui/system';
import {
  DownloadFilesContent,
  RC5ActivityTypeEnum,
  DownloadFileData,
  OuterStyle,
} from '@rapid-cmi5/cmi5-build-common';
import {
  ActivityBody,
  ActivityCard,
  ActivityHeader,
  FormCrudType,
  FormStateType,
  FileFormFieldArray,
  FileDownloadLink,
  FormControlUIProvider,
  MiniForm,
} from '@rapid-cmi5/ui';
import { UseFormReturn } from 'react-hook-form';
import { useState } from 'react';
import { useSelector } from 'react-redux';
import { useAssetUploadHandlers } from '../../../../state/course/useUploadFile';
import * as yup from 'yup';
import { currentAuPath } from '../../../../state/store/courseBuilderReducer';
import {
  ASSET_DIRS,
  useLessonAssets,
} from '../../../../state/course/LessonAssetsContext';

/**
 * Authors can attach multiple files to the lesson.
 * @param param0
 * @returns
 */
export const DownloadFilesForm = ({
  contextMenu,
  crudType,
  defaultFormData,
  deleteButton,
  onSave,
  testId,
  innerSx,
  outerSx,
  outerStyle,
}: {
  contextMenu?: JSX.Element;
  crudType: FormCrudType;
  defaultFormData: DownloadFilesContent;
  deleteButton?: JSX.Element;
  handleCloseModal?: () => void;
  onSave?: (activity: RC5ActivityTypeEnum, data: DownloadFilesContent) => void;
  testId?: string;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
}) => {
  const { file: fileUploadHandler } = useAssetUploadHandlers();
  const [pendingUploads, setPendingUploads] = useState(0);
  const uploading = pendingUploads > 0;
  // A drop can start several uploads. The form must also wait on keyboard submit.
  const validationSchema = yup
    .object()
    .test(
      'uploads',
      'Wait for the files to finish uploading.',
      () => !uploading,
    );

  const uploadFile = async (file: File) => {
    setPendingUploads((count) => count + 1);
    try {
      return await fileUploadHandler(file);
    } finally {
      setPendingUploads((count) => count - 1);
    }
  };
  const auDir = useSelector(currentAuPath);

  const { getLocalFileBlob, getLocalFileBlobUrl } = useLessonAssets();

  /**
   * fileDownloadHandler
   * @param fileData
   * @returns Blob
   */
  const fileDownloadHandler = async (fileData: DownloadFileData) => {
    const theBlob = await getLocalFileBlob(
      `./${ASSET_DIRS.file}/${fileData.path}`,
      fileData.type,
    );

    return theBlob;
  };

  const onSaveAction = (data: DownloadFilesContent) => {
    if (onSave) {
      onSave(RC5ActivityTypeEnum.download, data);
    }
  };

  /**
   * Returns form fields unique to this form
   * @param {UseFormReturn} formMethods React hook form methods
   * @param {FormStateType} formState React hook form state fields (ex. errors, isValid)
   * @return {JSX.Element} Render elements
   */
  const getFormFields = (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ): JSX.Element => {
    return (
      <ActivityCard>
        <ActivityHeader
          label="Download file settings"
          kind="Download file"
          Icon={Download}
          tools={contextMenu}
        >
          {deleteButton}
        </ActivityHeader>
        <ActivityBody>
          {uploading && <Box role="status">Uploading files…</Box>}
          <FileFormFieldArray
            arrayFieldName="files"
            crudType={crudType}
            formMethods={formMethods}
            formState={formState}
            downloadHandler={fileDownloadHandler}
            testId={testId}
            uploadHandler={uploadFile}
          />
        </ActivityBody>
      </ActivityCard>
    );
  };

  return (
    <>
      {auDir && crudType === FormCrudType.preview && (
        <Box>
          {defaultFormData.files.map((fileData: DownloadFileData) => {
            return (
              <FileDownloadLink
                fileData={fileData}
                auDir={auDir}
                filePath={`./${ASSET_DIRS.file}/${fileData.path}`}
                getLinkUrl={getLocalFileBlobUrl}
              />
            );
          })}
        </Box>
      )}
      {crudType !== FormCrudType.preview && (
        <FormControlUIProvider>
          <MiniForm
            activity
            outerSx={outerSx}
            outerStyle={outerStyle}
            autoSaveDebounceTime={1000}
            dataCache={defaultFormData}
            doAction={onSaveAction}
            formSxProps={innerSx}
            getFormFields={getFormFields}
            loadingButtonText="Saving"
            shouldAutoSave={crudType === FormCrudType.edit}
            shouldCheckIsDirty={true}
            shouldDisplaySave={false}
            submitButtonText="Save"
            validationSchema={validationSchema}
          />
        </FormControlUIProvider>
      )}
    </>
  );
};
