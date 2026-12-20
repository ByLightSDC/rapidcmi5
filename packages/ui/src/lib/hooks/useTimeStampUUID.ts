import { v4 as uuidv4 } from 'uuid';

const generateId = (timestamp?: string) => {
  const time = timestamp || Date.now();

  const date = new Date(time);
  const timestampStr =
    date.getFullYear().toString() +
    (date.getMonth() + 1).toString().padStart(2, '0') +
    date.getDate().toString().padStart(2, '0') +
    date.getHours().toString().padStart(2, '0') +
    date.getMinutes().toString().padStart(2, '0') +
    date.getSeconds().toString().padStart(2, '0');

  const uuid = uuidv4();

  return `${timestampStr}-${uuid}`;
};

export const useTimeStampUUID = () => {
  return { generateId };
};
