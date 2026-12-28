import axios from 'axios';
import { httpFailure } from '../httpFailure';
import { AuMappingService } from '../auMappingService';
import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import FormData from 'form-data';
import fs from 'fs';
export interface OpendashCmi5Course {
  identifier: string;
  name: string;
  description: string;
  provider: string;
  enrollmentType: string;
  pacing: string;
  venue: string;
  status: string;
  classification: string;
  countryOfOrigin: string;
  publisher: string;
}

export interface OpenDashImport {
  dirpath: string;
  filename: string;
  courseId: string;
  moduleIndex: number;
}

export interface OpendashUploadServiceDeps {
  baseUrl: string;
  jwt: string;
  useRealAuid: boolean;
}

export class OpendashUploadService {
  private jwt: string;
  private baseUrl: string;
  private provider = '84ed0282-9f49-48a4-9a01-c51e871b9ef9';
  private enrollmentType = 'SelfEnroll';
  private venue = 'Online';
  private publisher = 'PCTE/DoD/USCC/PCTE Program Management/Vendors/Metova';
  private classification = 'UNCLASSIFIED';
  private status = 'published';
  private countryOfOrigin = 'US';
  private pacing = 'SelfPaced';
  private useRealAuid: boolean;

  constructor({ jwt, baseUrl, useRealAuid }: OpendashUploadServiceDeps) {
    this.jwt = jwt;
    this.baseUrl = baseUrl.replace(/\/$/, ''); // remove trailing slash if any

    this.useRealAuid = useRealAuid;
  }

  private get headers() {
    return {
      Authorization: `Bearer ${this.jwt}`,
    };
  }

  private async getAllCourses(searchName: string) {
    const url = `${this.baseUrl}/service-arch-api/v1/activities`;
    const response = await axios.get(url, {
      headers: this.headers,
      params: {
        $skip: 0,
        $take: 10,
        $search: searchName,
        $orderBy: 'name asc',
      },
    });
    return response?.data;
  }

  private async getCourse(uuid: string) {
    const url = `${this.baseUrl}/service-arch-api/cms/v1/courses/${uuid}`;
    const response = await axios.get(url, { headers: this.headers });
    const { id, queueName } = response.data ?? {};
    if (id && queueName) {
      const jobData = await this.checkJobStatus(id, queueName);
      return jobData.data;
    }
    return null;
  }

  private async createCourse(course: OpendashCmi5Course) {
    const url = `${this.baseUrl}/service-arch-api/cms/v1/courses`;
    const response = await axios.post(url, course, {
      headers: { ...this.headers, 'Content-Type': 'application/json' },
    });
    const { id, queueName } = response.data ?? {};
    if (id && queueName) {
      const jobData = await this.checkJobStatus(id, queueName);
      return jobData.data;
    }
    return response.data;
  }

  private async publishCourse(uuid: string) {
    const url = `${this.baseUrl}/service-arch-api/cms/v1/courses/${uuid}/publish`;
    const response = await axios.post(url, {}, { headers: this.headers });
    const { id, queueName } = response.data ?? {};
    if (id && queueName) {
      const jobData = await this.checkJobStatus(id, queueName);
      return jobData.data;
    }
  }

  private async importCmi5Archive(data: OpenDashImport) {
    const url = `${this.baseUrl}/service-arch-api/activity-registry/v1/cmi5/import`;
    const response = await axios.post(url, data, {
      headers: { ...this.headers, 'Content-Type': 'application/json' },
    });
    const { id, queueName } = response.data ?? {};
    if (id && queueName) {
      const jobData = await this.checkJobStatus(id, queueName);
      return jobData.data;
    }
  }

  private async checkJobStatus(jobId: string, queueName: string) {
    const deadline = Date.now() + 10 * 60 * 1000;
    const url = `${this.baseUrl}/service-arch-api/jobs/${encodeURIComponent(queueName)}/${encodeURIComponent(jobId)}`;
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      try {
        const res = await axios.get(url, {
          headers: this.headers,
          signal: AbortSignal.timeout(Math.min(30000, remaining)),
        });
        const { state, progress } = res.data ?? {};
        if (state === 'failed') throw new Error('Import job failed');
        if (state === 'completed' || (!state && progress === 100)) {
          return res.data;
        }
      } catch (error) {
        if (!axios.isAxiosError(error)) throw error;
        const status = error.response?.status;
        if (status && status !== 404 && status < 500) {
          throw httpFailure('Could not check import status', error);
        }
      }
      const delay = Math.min(2000, deadline - Date.now());
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    }
    throw new Error(
      'The import may still finish. Check the course in OpenDash before trying again.',
    );
  }

  private async uploadCmi5(zipPath: string) {
    const url = `${this.baseUrl}/service-arch-api/v2/lms/courses/import/cmi5`;
    const form = new FormData();
    form.append('file', fs.createReadStream(zipPath));
    form.append('overwrite', 'false');
    const response = await axios
      .post(url, form, {
        headers: { ...this.headers, ...form.getHeaders() },
      })
      .catch((error: unknown) => {
        throw httpFailure('Course upload failed', error);
      });

    const { id, queueName, state } = response.data ?? {};
    if (state === 'failed') throw new Error('Import job failed');
    if (queueName !== undefined || response.status === 202) {
      if (
        typeof queueName !== 'string' ||
        !queueName ||
        !((typeof id === 'string' && id) || typeof id === 'number')
      )
        throw new Error('Import job details are incomplete');
      await this.checkJobStatus(String(id), queueName);
    }
    console.log('Successfully uploaded course');
  }

  public async uploadCourse(
    courseData: CourseData,
    auMappingService: AuMappingService,
    zipPath: string,
    applyAuMappings = false,
  ) {
    let existingCourse;
    try {
      const allCourses = await this.getAllCourses(courseData.courseTitle);
      existingCourse = allCourses?.data?.find(
        (course: { name: string }) => course.name === courseData.courseTitle,
      );
    } catch (error) {
      throw httpFailure('Could not get courses', error);
    }

    if (existingCourse) {
      console.log('Course already exists');
      if (applyAuMappings) {
        if (this.useRealAuid) {
          await auMappingService.resolveAllAus(courseData, this.baseUrl);
        } else {
          await auMappingService.resolveAllAus(
            courseData,
            this.baseUrl,
            existingCourse.identifier,
          );
        }
      }
      return;
    }

    await this.uploadCmi5(zipPath);
    if (applyAuMappings) {
      await auMappingService.resolveAllAus(courseData, this.baseUrl);
    }
  }
}
