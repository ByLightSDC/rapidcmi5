/* eslint-disable @typescript-eslint/no-empty-function */
/* eslint-disable @typescript-eslint/no-explicit-any */

import { httpStatus } from '../../../utils/httpStatus';
import React, { createContext, useCallback, useRef, useState } from 'react';
import { ReactFlowInstance } from 'reactflow';
import type { ConsolePopupProps } from './ConsolePopup';
import { DeployedRangeConsoleStatusEnum } from '@rapid-cmi5/range-api-client';

export const ScenarioActivityIdContext = createContext<string | undefined>(
  undefined,
);

export type ConsoleKind = 'machine' | 'container';

/** A console the learner opened, wherever it is shown. */
export type OpenConsole = {
  /** The connection, which is open once at most. */
  id: string;
  name: string;
  kind: ConsoleKind;
  protocol: string | null;
  /** The deployed scenario. A team lesson can have several. */
  scenarioId?: string;
  popup: ConsolePopupProps;
};

export interface ConsoleWindows {
  inSight: string[];
  connected: string[];
  close?: (connectionId: string) => void;
}

interface iConsoleContext {
  addConsoleWindow: (
    connectionId: string,
    connectionType: string,
    connectionUrl: string,
    title: string,
    resizeMethod: string | null | undefined,
    protocol: string | null,
    overrideRangeId?: string,
    overrideScenarioId?: string,
    activityId?: string,
    kind?: ConsoleKind,
  ) => Promise<any>;
  removeConsoleWindow: (connectionId: string) => void;
  /** The consoles that the learner can see now. The others are open all the same. */
  inSight: ReadonlySet<string>;
  connected: ReadonlySet<string>;
  /** Closes a console as the button of its window does. */
  closeConsole: (connectionId: string) => void;
  /** For the windows, which know what is in sight and how to close it. */
  setWindows: (windows: ConsoleWindows) => void;
  currentZIndex: number;
  isConsoleReady: (status?: DeployedRangeConsoleStatusEnum) => boolean;
  setCurrentZIndex: (currIndex: number) => void;
  consoles: OpenConsole[];
  /** The console the learner asked for last. The count grows with every request. */
  shown: { id: string; count: number };
  setReactFlowInstance: (obj: any) => void;
  setIsDockingEnabled: (bool: boolean) => void;
  isDockingEnabled: () => boolean;
  setStoredWindowSettings: (
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    isMaximized: boolean,
  ) => void;
  getStoredWindowSettings: (id: string) => any;
  screenToViewport: (obj: any) => any;
  viewportToScreen: (obj: any) => any;
  sendScenarioEvent: (
    eventType: 'console_open' | 'copy_paste_change',
    metadata?: Record<string, any>,
  ) => Promise<void>;
}

export const ConsoleContext = createContext<iConsoleContext>({
  addConsoleWindow: async (
    connectionId: string,
    connectionType: string,
    connectionUrl: string,
    title: string,
    resizeMethod: string | null | undefined,
    protocol: string | null,
  ) => {},
  removeConsoleWindow: (connectionId: string) => {},
  inSight: new Set(),
  connected: new Set(),
  closeConsole: () => {},
  setWindows: () => {},
  consoles: [],
  shown: { id: '', count: 0 },
  currentZIndex: -1,
  isConsoleReady: (status?: DeployedRangeConsoleStatusEnum) => true,
  setCurrentZIndex: (currIndex: number) => {},
  setReactFlowInstance: (obj: any) => {},
  setIsDockingEnabled: (bool: boolean) => {},
  isDockingEnabled: () => {
    return false;
  },
  setStoredWindowSettings: (
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    isMaximized: boolean,
  ) => {},
  getStoredWindowSettings: (id: string) => {
    return { x: 0, y: 0, width: 0, height: 0, isMaximized: false };
  },
  screenToViewport: (obj: any) => {},
  viewportToScreen: (obj: any) => {},
  sendScenarioEvent: async () => {},
});

/**
 * @interface tProviderProps
 * @property {*} [children] Children
 */
interface tProviderProps {
  children?: React.ReactNode;
  routeDelim?: string;
  isRouteRelative?: boolean;
  guacUser?: string;
  guacPassword?: string;
  isEnabled?: boolean;
  rangeId?: string;
  scenarioId?: string;
  onScenarioEvent?: (
    eventType: 'console_open' | 'copy_paste_change',
    scenarioId?: string,
    metadata?: Record<string, any>,
    activityId?: string,
  ) => Promise<void>;
}

export function ConsoleProvider(props: tProviderProps) {
  const {
    children,
    isRouteRelative = false,
    routeDelim = '/',
    guacUser,
    guacPassword,
    rangeId,
    scenarioId,
    onScenarioEvent,
  } = props;
  const reactFlowInstanceRef = useRef<ReactFlowInstance | null>(null);
  const isDockingEnabledRef = useRef(false);
  const windowPositionDataRef = useRef(new Map());

  // console windows
  const [currentZIndex, setCurrentZIndex] = useState<number>(9999);
  const [consoles, setConsoles] = useState<OpenConsole[]>([]);
  const [shown, setShown] = useState({ id: '', count: 0 });
  // Also holds a console that is still opening, so a double click opens one.
  const openIds = useRef(new Set<string>());
  const [windows, setReported] = useState(() => ({
    inSight: new Set<string>(),
    connected: new Set<string>(),
  }));
  const reported = useRef(windows);
  const close = useRef<ConsoleWindows['close']>();

  const setWindows = useCallback(
    ({ inSight, connected, close: onClose }: ConsoleWindows) => {
      close.current = onClose;
      // The windows report after each drawing. Only a change needs another render.
      const same = (ids: string[], previous: Set<string>) =>
        ids.length === previous.size && ids.every((id) => previous.has(id));
      if (
        same(inSight, reported.current.inSight) &&
        same(connected, reported.current.connected)
      )
        return;
      reported.current = {
        inSight: new Set(inSight),
        connected: new Set(connected),
      };
      setReported(reported.current);
    },
    [],
  );

  const closeConsole = (connectionId: string) => close.current?.(connectionId);

  const showConsole = (id: string) =>
    setShown(({ count }) => ({ id, count: count + 1 }));

  const addConsoleWindow = async (
    connectionId: string,
    connectionType: string,
    connectionUrl: string,
    title: string,
    resizeMethod: string | null | undefined,
    protocol: string | null,
    overrideRangeId?: string,
    overrideScenarioId?: string,
    activityId?: string,
    kind: ConsoleKind = 'machine',
  ) => {
    if (openIds.current.has(connectionId)) {
      showConsole(connectionId);
      return;
    }
    openIds.current.add(connectionId);

    setConsoles((before) => [
      ...before,
      {
        id: connectionId,
        name: title,
        kind,
        protocol,
        scenarioId: overrideScenarioId || scenarioId,
        popup: {
          currentZIndex,
          isRouteRelative,
          routeDelim,
          setCurrentZIndex,
          title,
          // details data from graph response
          connectionId,
          connectionType,
          connectionUrl,
          guacUserName: guacUser,
          guacPassword,
          rangeId: overrideRangeId || rangeId,
          resizeMethod,
          protocol,
          // Note: unable to use the token we already use for API calls. must grab new
          // app. However, if you pass an empty string, a new token will be grabbed.
          scenarioId: overrideScenarioId || scenarioId,
          token: '',
        },
      },
    ]);
    showConsole(connectionId);

    // The console is open already, because this answer can stay away.
    await sendScenarioEvent(
      'console_open',
      { connectionId, connectionType, title },
      overrideScenarioId || scenarioId,
      activityId,
    );
  };

  const removeConsoleWindow = (connectionId: string) => {
    openIds.current.delete(connectionId);
    setConsoles((before) => before.filter(({ id }) => id !== connectionId));
  };

  /**
   * Returns whether console is ready for launching
   * @param {DeployedRangeConsoleStatusEnum} [status] Current status of console
   * @returns {boolean}
   */
  const isConsoleReady = (status?: DeployedRangeConsoleStatusEnum) => {
    if (status) {
      return status === DeployedRangeConsoleStatusEnum.Ready;
    }
    return false;
  };

  function setInstance(instance: ReactFlowInstance) {
    reactFlowInstanceRef.current = instance;
  }

  function setIsDockingEnabled(isDockingEnabled: boolean) {
    isDockingEnabledRef.current = isDockingEnabled;
  }

  function isDockingEnabled() {
    return isDockingEnabledRef.current;
  }

  function setStoredWindowSettings(
    id: string,
    x: number,
    y: number,
    width: number,
    height: number,
    isMaximized: boolean,
  ) {
    windowPositionDataRef.current.set(id, {
      x: x,
      y: y,
      width: width,
      height: height,
      isMaximized: isMaximized,
    });
  }

  function getStoredWindowSettings(id: string) {
    return windowPositionDataRef.current.get(id);
  }

  function screenToViewport(position: any) {
    // Note: the snapToGrid flag is a new feature of react flow that doesn't yet exist in it's typescript defs.
    // Setting this flag to false prevents the position conversion from snapping to a whole x and y number.
    // @ts-expect-error The type definition declares only the position parameter.
    return reactFlowInstanceRef.current?.screenToFlowPosition(position, {
      snapToGrid: false,
    });
  }

  function viewportToScreen(position: any) {
    // @ts-expect-error The type definition declares only the position parameter.
    return reactFlowInstanceRef.current?.flowToScreenPosition(position, {
      snapToGrid: false,
    });
  }

  const sendScenarioEvent = async (
    eventType: 'console_open' | 'copy_paste_change',
    metadata?: Record<string, any>,
    deployedId = scenarioId,
    activityId?: string,
  ) => {
    if (onScenarioEvent) {
      try {
        await onScenarioEvent(eventType, deployedId, metadata, activityId);
      } catch (error) {
        console.warn('Failed to send scenario event', {
          status: httpStatus(error),
        });
      }
    }
  };

  return (
    <ConsoleContext.Provider
      value={{
        addConsoleWindow,
        removeConsoleWindow,
        ...windows,
        closeConsole,
        setWindows,
        currentZIndex,
        isConsoleReady,
        setCurrentZIndex,
        consoles,
        shown,
        setReactFlowInstance: setInstance,
        setIsDockingEnabled: setIsDockingEnabled,
        isDockingEnabled: isDockingEnabled,
        setStoredWindowSettings: setStoredWindowSettings,
        getStoredWindowSettings: getStoredWindowSettings,
        screenToViewport: screenToViewport,
        viewportToScreen: viewportToScreen,
        sendScenarioEvent,
      }}
    >
      {children}
    </ConsoleContext.Provider>
  );
}
