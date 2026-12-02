import type {
  DeployedRangeConsole,
  DeployedScenario,
  MetaIconTypeEnum,
  RangeVMKubevirtVmStatusEnum,
  RangeContainerStatusEnum,
} from '@rangeos-nx/frontend/clients/devops-api';

type FixtureConsole = {
  name: string;
  protocol: NonNullable<DeployedRangeConsole['protocol']>;
  status?: DeployedRangeConsole['status'];
  message?: string;
};
type Resource = {
  name: string;
  status?: RangeContainerStatusEnum;
  message?: string;
  icon?: MetaIconTypeEnum;
  consoles?: FixtureConsole[];
};
type Grader = {
  name: string;
  enabled?: boolean;
  question?: string;
  completed?: boolean;
};
type ScenarioFixture = {
  scenarioId: string;
  name: string;
  status: DeployedScenario['status'];
  message?: string;
  vms: (Resource & { powerState?: RangeVMKubevirtVmStatusEnum })[];
  containers: Resource[];
  graders: Grader[];
};

// Edit these values and reload the lesson with ?fixture=team-graders.
export const scenarioFixture: ScenarioFixture = {
  scenarioId: '8afa7fb6-0026-48cf-8e46-e7b987940787',
  name: 'test_rta',
  status: 'Ready',
  vms: [
    {
      name: 'Windows Analyst',
      icon: 'Workstation',
      powerState: 'Running',
      consoles: [
        {
          name: 'Analyst desktop',
          protocol: 'rdp',
        },
      ],
    },
  ],
  containers: [
    {
      name: 'Log collector',
      icon: 'Server',
      consoles: [{ name: 'Collector shell', protocol: 'ssh' }],
    },
  ],
  graders: [
    { name: 'RTA T12 - Windows Analyst - step 1 turnover note opened' },
    { name: 'RTA T12 - Case Management - Step 1 turnover ticket reviewed' },
    { name: 'RTA T12 - SIEM - step 2 SIEM access' },
    { name: 'RTA T12 - Windows Analyst - step 2 browser reached SIEM' },
    { name: 'RTA T12 - SIEM - step 3 endpoint platform' },
    { name: 'RTA T12 - SIEM - step 3 endpoint status ground truth' },
    { name: 'RTA T12 - SIEM - step 4 source status reviewed' },
    { name: 'RTA T12 - SIEM - step 4 freshness ground truth' },
    { name: 'RTA T12 - Apache Server - stale source planted' },
    { name: 'RTA T12 - Windows 11 - step 4 SIEM telemetry fresh' },
    { name: 'RTA T12 - DC01 - step 4 auth log source fresh (ground truth)' },
    { name: 'RTA T12 - Windows Analyst - step 5 incident template opened' },
    { name: 'RTA T12 - Case Management - Step 5 readiness ticket created' },
    {
      name: 'RTA T12 - Windows Analyst - step 6 escalation matrix and roster opened',
    },
    { name: 'RTA T12 - SIEM - step 7 marker searched' },
    { name: 'RTA T12 - SIEM - step 7 pivot to marker host' },
    { name: 'RTA T12 - Case Management - Step 7 verification entry' },
    { name: 'RTA T12 - Windows 11 - step 7 benign test event planted' },
    { name: 'RTA T12 - Case Management - Step 8 deficiency recorded' },
    { name: 'RTA T12 - Apache Server - forwarder restarted during test' },
  ],
};
