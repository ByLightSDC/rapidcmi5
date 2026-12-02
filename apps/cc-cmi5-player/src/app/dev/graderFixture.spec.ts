import { Topic } from '@rangeos-nx/frontend/clients/hooks';
import { createGraderFixture } from './graderFixture';

jest.mock('@rangeos-nx/frontend/clients/hooks', () => ({
  Topic: {
    Scenario: 'scenario',
    ResourceScenario: 'deployedScenario',
    ResourceVM: 'vm',
    ResourceContainer: 'container',
    ResourceConsole: 'console',
    ResourceAutoGrader: 'grader',
  },
}));
jest.mock('./scenarioFixture.config', () => ({
  scenarioFixture: {
    scenarioId: 'lab',
    name: 'Preview',
    status: 'Creating',
    vms: [
      {
        name: 'Desktop',
        powerState: 'Paused',
        consoles: [{ name: 'Screen', protocol: 'vnc', status: 'NotReady' }],
      },
    ],
    containers: [{ name: 'Service', consoles: [] }],
    graders: [
      { name: 'Hidden', enabled: false },
      { name: 'Visible', completed: true, question: 'Ready?' },
    ],
  },
}));

it('uses configured owners, console readiness, and enabled grader defaults', () => {
  const fixture = createGraderFixture({ uuid: 'lab', name: 'Lesson lab' });
  const rows = fixture.updatesByTopic;
  const [vm] = Object.values(rows[Topic.ResourceVM]);
  const [container] = Object.values(rows[Topic.ResourceContainer]);
  expect(vm).toMatchObject({ name: 'Desktop', kubevirtVmStatus: 'Paused' });
  expect(fixture.ownedConsoles[vm.uuid]).toMatchObject([
    { rangeVM: vm.uuid, protocol: 'vnc', status: 'NotReady' },
  ]);
  expect(fixture.ownedConsoles[container.uuid]).toEqual([]);
  expect(Object.values(rows[Topic.ResourceAutoGrader])).toMatchObject([
    {
      autograder: {
        name: 'Visible',
        metadata: { rangeOsUI: { quizQuestion: { question: 'Ready?' } } },
      },
      result: { success: true },
    },
  ]);
  const other = createGraderFixture({ uuid: 'other', name: 'Other lab' });
  expect(other.ownedConsoles).toEqual({});
  expect(other.updatesByTopic[Topic.ResourceAutoGrader]).toEqual({});
});
