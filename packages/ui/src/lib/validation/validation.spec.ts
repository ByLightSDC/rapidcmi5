/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unused-vars */
import * as yup from 'yup';

import { ENUM_GROUP, UNIQUE_NAME_GROUP } from './validation';

describe('UNIQUE_NAME_GROUP validates', () => {
  const schema = yup.object().shape({
    field: UNIQUE_NAME_GROUP('existingNames'),
  });

  it('should pass for a name not in the existing list', async () => {
    const result = await schema.isValid({
      field: 'Lesson2',
      existingNames: ['Lesson1'],
    });
    expect(result).toEqual(true);
  });
  it('should pass when there are no existing names', async () => {
    const result = await schema.isValid({ field: 'Lesson1' });
    expect(result).toEqual(true);
  });
  it('should fail for an exact duplicate name', async () => {
    const result = await schema.isValid({
      field: 'Lesson1',
      existingNames: ['Lesson1'],
    });
    expect(result).toEqual(false);
  });
  it('should fail for a case-insensitive duplicate name', async () => {
    const result = await schema.isValid({
      field: 'lesson1',
      existingNames: ['Lesson1'],
    });
    expect(result).toEqual(false);
  });
  it('should fail for a duplicate name differing only by surrounding whitespace', async () => {
    const result = await schema.isValid({
      field: '  Lesson1  ',
      existingNames: ['Lesson1'],
    });
    expect(result).toEqual(false);
  });
  it('should still enforce the required rule from NAME_GROUP', async () => {
    const result = await schema.isValid({
      field: '',
      existingNames: ['Lesson1'],
    });
    expect(result).toEqual(false);
  });
});

describe('ENUM_GROUP validates', () => {
  const enumList = ['apple', 'banana', 'mango', 'orange'];
  const schemaRequired = yup.object().shape({
    data: ENUM_GROUP(enumList),
  });
  const schemaOptional = yup.object().shape({
    data: ENUM_GROUP(enumList, false),
  });

  it('should pass for value in enum list', async () => {
    let result = await schemaRequired.isValid({ data: 'mango' });
    expect(result).toEqual(true);
    result = await schemaOptional.isValid({ data: 'mango' });
    expect(result).toEqual(true);
  });

  it('should pass for no value for optional field', async () => {
    let result = await schemaOptional.isValid({ data: '' });
    expect(result).toEqual(true);
    result = await schemaOptional.isValid({ data: undefined });
    expect(result).toEqual(true);
    result = await schemaOptional.isValid({});
    expect(result).toEqual(true);
  });

  it('should fail for no value for required field', async () => {
    let result = await schemaRequired.isValid({ data: '' });
    expect(result).toEqual(false);
    result = await schemaRequired.isValid({ data: undefined });
    expect(result).toEqual(false);
    result = await schemaRequired.isValid({});
    expect(result).toEqual(false);

    // expect to get field to receive error
    try {
      await schemaRequired.validate({ data: '' });
      fail('should have received exception on validate');
    } catch (error: any) {
      expect(error?.errors[0]).toEqual(
        'Please select a valid value from dropdown',
      );
    }
    try {
      await schemaRequired.validate({ data: undefined });
      fail('should have received exception on validate');
    } catch (error: any) {
      expect(error?.errors[0]).toEqual('Field is required');
    }
  });

  it('should fail for value NOT in enum list', async () => {
    let result = await schemaRequired.isValid({ data: 'plum' });
    expect(result).toEqual(false);
    result = await schemaOptional.isValid({ data: 'plum' });
    expect(result).toEqual(false);

    // expect to get field to receive error
    try {
      await schemaRequired.validate({ data: 'plum' });
      fail('should have received exception on validate');
    } catch (error: any) {
      expect(error?.errors[0]).toEqual(
        'Please select a valid value from dropdown',
      );
    }
    try {
      await schemaOptional.validate({ data: 'plum' });
      fail('should have received exception on validate');
    } catch (error: any) {
      expect(error?.errors[0]).toEqual(
        'Please select a valid value from dropdown',
      );
    }
  });
});
