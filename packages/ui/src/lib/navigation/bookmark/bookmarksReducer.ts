export type tBookmarkMetaData = {
  metaProperty: string;
  metaValue: any;
};

export type tBookmark = {
  key: string;
  route: string;
  altModal?: any; //really a modal type
  meta?: any;
  label: string;
  isModal: boolean;
};
