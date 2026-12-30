import { config } from '@rapid-cmi5/ui';

type ComponentType = Exclude<keyof LoggingConfig['components'], 'all'>;

// Logging configuration - can be overridden by localStorage
interface LoggingConfig {
  enabled: boolean;
  level: LogLevel;
  components: {
    auManager: boolean;
    auth: boolean;
    cmi5: boolean;
    redux: boolean;
    navigation: boolean;
    hooks: boolean;
    api: boolean;
    performance: boolean;
    lms: boolean;
    media: boolean;
    all: boolean;
  };
}

export enum LogLevel {
  ERROR = 0,
  WARN = 1,
  INFO = 2,
  DEBUG = 3,
  TRACE = 4,
}

// Default configuration
const getDefaultLoggingConfig = (): LoggingConfig => {
  // TEMPORARY HARDCODE FOR DEVELOPMENT - FORCE DEBUG LOGGING
  const loggingEnabled = true;
  const loggingLevelStr = 'DEBUG';

  // Original code (commented out for now):
  // // Check both new LOGGING_ENABLED and legacy CLIENT_LOG
  // // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // const loggingEnabled =
  //   (config as any).LOGGING_ENABLED || config.CLIENT_LOG || false;
  // // eslint-disable-next-line @typescript-eslint/no-explicit-any
  // const loggingLevelStr = (config as any).LOGGING_LEVEL || 'INFO';

  let logLevel = LogLevel.INFO;
  switch (loggingLevelStr.toLowerCase()) {
    case 'error':
      logLevel = LogLevel.ERROR;
      break;
    case 'warn':
      logLevel = LogLevel.WARN;
      break;
    case 'info':
      logLevel = LogLevel.INFO;
      break;
    case 'debug':
      logLevel = LogLevel.DEBUG;
      break;
    case 'trace':
      logLevel = LogLevel.TRACE;
      break;
  }

  // Get component configuration from build-time config
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const buildTimeComponents = (config as any).LOGGING_COMPONENTS || {};

  // Default component settings (all enabled by default)
  const defaultComponents = {
    auth: true,
    auManager: true,
    cmi5: true,
    redux: true,
    navigation: true,
    hooks: true,
    api: true,
    performance: true,
    lms: true,
    media: true,
    all: true,
  };

  // Merge build-time component config with defaults
  const components = { ...defaultComponents, ...buildTimeComponents };

  return {
    enabled: loggingEnabled,
    level: logLevel,
    components,
  };
};

// Get logging config from localStorage or use defaults
const getLoggingConfig = (): LoggingConfig => {
  const defaultConfig = getDefaultLoggingConfig();
  try {
    const stored = localStorage.getItem('cmi5-player-logging-config');
    if (stored) {
      return { ...defaultConfig, ...JSON.parse(stored) };
    }
  } catch (e) {
    console.warn('Failed to parse logging config from localStorage');
  }
  return defaultConfig;
};

let loggingConfig = getLoggingConfig();

// Function to refresh logging config after overrides are loaded
export const refreshLoggingConfig = () => {
  const oldConfig = loggingConfig;
  loggingConfig = getLoggingConfig();
  logger.info('Logging configuration refreshed after overrides', {
    oldEnabled: oldConfig.enabled,
    newEnabled: loggingConfig.enabled,
    oldLevel: oldConfig.level,
    newLevel: loggingConfig.level,
  });
};

const shouldLog = (level: LogLevel, component?: ComponentType): boolean => {
  if (!loggingConfig.enabled) return false;
  if (level > loggingConfig.level) return false;

  // If no specific component is provided, check if "all" is enabled
  if (!component) {
    return loggingConfig.components.all;
  }

  // Check if "all" is enabled - if so, allow logging unless component is explicitly disabled
  if (loggingConfig.components.all) {
    // If component is explicitly set to false, don't log
    if (loggingConfig.components[component] === false) return false;
    return true;
  }

  // If "all" is not enabled, only log if the specific component is enabled
  return loggingConfig.components[component] === true;
};

const formatMessage = (
  component: ComponentType | undefined,
  message: string,
): string => {
  const timestamp = new Date().toISOString().substr(11, 12);
  const componentPrefix = component ? `[${component.toUpperCase()}]` : '';
  return `${timestamp} ${componentPrefix} ${message}`;
};

// Main logging function
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const logger = {
  error: (message: string, data?: any, component?: ComponentType) => {
    if (shouldLog(LogLevel.ERROR, component)) {
      const formattedMsg = formatMessage(component, message);
      if (data !== undefined) {
        console.error(`%c${formattedMsg}`, 'font-weight: bold', data);
      } else {
        console.error(`%c${formattedMsg}`, 'font-weight: bold');
      }
    }
  },

  warn: (message: string, data?: any, component?: ComponentType) => {
    if (shouldLog(LogLevel.WARN, component)) {
      const formattedMsg = formatMessage(component, message);
      if (data !== undefined) {
        console.warn(`%c${formattedMsg}`, 'font-weight: bold', data);
      } else {
        console.warn(`%c${formattedMsg}`, 'font-weight: bold');
      }
    }
  },

  info: (message: string, data?: any, component?: ComponentType) => {
    if (shouldLog(LogLevel.INFO, component)) {
      const formattedMsg = formatMessage(component, message);
      if (data !== undefined) {
        console.log(formattedMsg, data);
      } else {
        console.log(formattedMsg);
      }
    }
  },

  debug: (message: string, data?: any, component?: ComponentType) => {
    if (shouldLog(LogLevel.DEBUG, component)) {
      const formattedMsg = formatMessage(component, message);
      if (data !== undefined) {
        console.log(formattedMsg, data);
      } else {
        console.log(formattedMsg);
      }
    }
  },

  trace: (message: string, data?: any, component?: ComponentType) => {
    if (shouldLog(LogLevel.TRACE, component)) {
      const formattedMsg = formatMessage(component, message);
      if (data !== undefined) {
        console.log(formattedMsg, data);
      } else {
        console.log(formattedMsg);
      }
    }
  },

  // Performance timing helpers
  time: (label: string, component?: ComponentType) => {
    if (shouldLog(LogLevel.DEBUG, component)) {
      console.time(formatMessage(component, label));
    }
  },

  timeEnd: (label: string, component?: ComponentType) => {
    if (shouldLog(LogLevel.DEBUG, component)) {
      console.timeEnd(formatMessage(component, label));
    }
  },

  // Group logging for complex operations
  group: (title: string, component?: ComponentType) => {
    if (shouldLog(LogLevel.INFO, component)) {
      console.group(formatMessage(component, title));
    }
  },

  groupEnd: () => {
    if (loggingConfig.enabled) {
      console.groupEnd();
    }
  },
};

// Backward compatibility - keep existing function names
export const debugLogError = (message: string, data?: any) =>
  logger.error(message, data);
export const debugLog = (message: string, data?: any) =>
  logger.info(message, data);

// Initialize logging
if (loggingConfig.enabled) {
  logger.info('CMI5 Player logging system initialized', {
    config: loggingConfig,
    buildTimeConfig: {
      enabled: (config as any).LOGGING_ENABLED || config.CLIENT_LOG || false,
      level: (config as any).LOGGING_LEVEL || 'INFO',
      components: (config as any).LOGGING_COMPONENTS || 'all',
    },
  });
} else {
  // Even if logging is disabled, log this once to console to help debug
  console.log('🔍 CMI5 Player logging system initialized but DISABLED', {
    config: loggingConfig,
    buildTimeConfig: {
      enabled: (config as any).LOGGING_ENABLED || config.CLIENT_LOG || false,
      level: (config as any).LOGGING_LEVEL || 'INFO',
      components: (config as any).LOGGING_COMPONENTS || 'all',
    },
    currentOrigin:
      typeof window !== 'undefined' ? window.location.origin : 'server',
  });
}
