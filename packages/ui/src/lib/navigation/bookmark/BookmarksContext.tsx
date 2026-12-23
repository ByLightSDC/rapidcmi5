import { createContext } from 'react';
import { tBookmark, tBookmarkMetaData } from './bookmarksReducer';

/**
 * @interface IBookmarksContext
 * @property { tBookmark[] } bookmarks Bookmark data
 * @property { [key: string]: string } formData Form field data
 * @property { [key: string]: string } globalData Form field data
 * @property {() => void} clearAllBookmarks Clear All Bookmark Data
 * @property {() => void} clearAllForms Clear All Form Data
 * @property {(key: string) => any} getFormDataByKey Get Form Field Data By Key
 * @property {()=> string} getLastBookMarkRecordId Returns the uuid of the last cued bookmark item
 * @property {(bookmark: tBookmark) => void} addBookmark Add a bookmark to the stack
 * @property {() => void} removeLastBookmark Remove bookmark from top of stack
 * @property {() => void} restoreBookmark Route to bookmark on top of stack
 * @property {(meta: tBookmarkMetaData) => void} addMetaDataToBookmark Append meta data to bookmark at top of stack
 * @property {(metaProperty: string) => any} getMetaDataFromBookmark  Get meta data to bookmark at top of stack
 * @property {(data: any) => void} addCreatedToBookmark Append meta data about a newly created object to the bookmark at top of stack
 * @property {() => void} clearCreatedFromBookmark Clear meta data about a newly created object to the bookmark at top of stack
 * @property {(meta:any) => void} addModalToBookmark Append meta data about a modal to the bookmark at top of stack
 * @property {() => void} clearModalFromBookmark Clear meta data about a modal to the bookmark at top of stack
 * @property {(key: string) => void} clearForm Clear Form Data By Key
 * @property {(key: string, value: any) => void} saveForm Save Form Data To Local Bookmarks State
 */
interface IBookmarksContext {
  bookmarks: tBookmark[];
  formData: { [key: string]: any };
  globalData: { [key: string]: any };
  clearAllBookmarks: () => void;
  clearAllForms: () => void;
  getLastBookMarkRecordId: () => string;
  getFormDataByKey: (key: string) => any;
  getGlobalDataByKey: (key: string) => any;
  getLastBookmark: () => tBookmark | null;
  addBookmark: (bookmark: tBookmark) => void;
  removeLastBookmark: () => void;
  restoreBookmark: () => void;
  restoreModal: () => boolean;
  addMetaDataToBookmark: (meta: tBookmarkMetaData) => void;
  getMetaDataFromBookmark: (metaProperty: string) => any;
  clearMetaFromBookmark: (metaProperty: string) => void;
  clearForm: (key: string) => void;
  closeForm: (data: any) => string | undefined; //submit or cancel form
  saveForm: (key: string, value: any) => void; //when form values change, persist
  // Convenience Methods - Refactor?
  addCreatedToBookmark: (data: any) => void;
  clearCreatedFromBookmark: () => void;
  addModalToBookmark: (meta: any) => void;
  clearModalFromBookmark: () => void;
}

/** @constant
 * Context for bookmarks
 *  @type {React.Context<IBookmarksContext>}
 */
export const BookmarksContext = createContext<IBookmarksContext>(
  {} as IBookmarksContext, // this allows us to create the context without having to default values
);
