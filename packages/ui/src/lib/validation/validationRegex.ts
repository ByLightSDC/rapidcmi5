/** REGEX Patterns to use for validations */

export const accessKeyRegex = /^[A-Z0-9]{20}$/;
export const accessKeySecretRegex = /^[a-zA-Z0-9+/]{40}$/;
export const amazonMachineIdRegex = /^ami-[0-9a-fA-F]{17}$/;
export const macAddressErrorMessage = 'ex: 11:22:33:44:55:66';
export const macAddressRegex = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$/;
export const metaDataLabelRegex =
  /^(([a-zA-z0-9][-a-zA-z0-9_.]*)?[a-za-z0-9])?$/;

export const cpeFieldRegex =
  /((\?*|\*?)([a-zA-Z0-9\-._]|(\\[\\*?!"#$$%&'()+,/:;<=>@[\]^`{|}~]))+(\?*|\*?))|[*-]/;
export const cpeLanguageRegex =
  /([a-zA-Z]{2,3}(-([a-zA-Z]{2}|[0-9]{3}))?)|[*-]/;

// date & time formats
export const timeHHMMSSRegex = /^([01][0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9])$/;

export const descriptionRegex = /^[0-9a-zA-Z\s_\-\W']*$/;
export const domainNameRegex =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;
// the following special domain name regex is currently for DNS Records of type MX
// it is a preference (priority) number followed by a domain  example: 10 mail.domain.com
export const preferencedDomainNameRegex =
  /^[0-9]{1,3}[\s]+(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9]$/;
export const emailRegex =
  /^(([^<>()[\]\\.,;:\s@"]+(\.[^<>()[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;

export const hostNameRegex = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

// check for valid IPv4 address with NO cidr suffix (example: 10.10.10.10)
export const ipv4Regex =
  /^(([0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])\.){3}([0-9]|[1-9][0-9]|1[0-9]{2}|2[0-4][0-9]|25[0-5])$/;

// check for valid IPv6 address with NO cidr suffix (example: AA:AA::AA:AA)
export const ipv6Regex =
  /^(?:(?:[a-fA-F\d]{1,4}:){7}(?:[a-fA-F\d]{1,4}|:)|(?:[a-fA-F\d]{1,4}:){6}(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|:[a-fA-F\d]{1,4}|:)|(?:[a-fA-F\d]{1,4}:){5}(?::(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,2}|:)|(?:[a-fA-F\d]{1,4}:){4}(?:(?::[a-fA-F\d]{1,4}){0,1}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,3}|:)|(?:[a-fA-F\d]{1,4}:){3}(?:(?::[a-fA-F\d]{1,4}){0,2}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,4}|:)|(?:[a-fA-F\d]{1,4}:){2}(?:(?::[a-fA-F\d]{1,4}){0,3}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,5}|:)|(?:[a-fA-F\d]{1,4}:){1}(?:(?::[a-fA-F\d]{1,4}){0,4}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,6}|:)|(?::(?:(?::[a-fA-F\d]{1,4}){0,5}:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)(?:\\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d|\d)){3}|(?::[a-fA-F\d]{1,4}){1,7}|:)))(?:%[0-9a-zA-Z]{1,})?$/;

// latitude range -90 to 90
export const latitudeRegex =
  /^$|^(\+|-)?(?:90(?:(?:\.0{1,})?)|(?:[0-9]|[1-8][0-9])(?:(?:\.[0-9]{1,})?))$/;
// longitude range -180 to 180
export const longitudeRegex =
  /^$|^(\+|-)?(?:180(?:(?:\.0{1,})?)|(?:[0-9]|[1-9][0-9]|1[0-7][0-9])(?:(?:\.[0-9]{1,})?))$/;

export const labelNameRegex = /^(([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9])?$/;
export const nameRegex = /^[0-9a-z A-Z_\-'\W][^\n\r\t]*$/;

// for resource quantity (storage/ memory) storeed as string (based on BE ResourceQuantity in decorators.ts and swagger)
export const resourceQuantityRegex =
  /^(([0-9]+(\.[0-9]*)?)|(\.[0-9]+))(([KMGTPE]i)|[numkMGTPE]|([eE](\+|-)?(([0-9]+(\.[0-9]*)?)|(\.[0-9]+))))?$/;
export const resourceQuantityErrorMessage =
  'Must be a valid quantity and unit combination';

export const httpsUriRegex = /^https:\/\/[a-zA-Z0-9/._-]+$/;

// currently we only handle V4 UUIDs - this is the regex as defined in swagger for BE api
export const uuidRegex =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;
