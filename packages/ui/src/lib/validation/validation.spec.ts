/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unused-vars */
import * as yup from 'yup';

import {
  ENUM_GROUP,
  NAME_GROUP,
  UNIQUE_NAME_GROUP,
  UUID_GROUP,
} from './validation';
import { NAME_BASE, REQUIRED_ERROR, UUID_BASE } from './validationTypes';

describe('NAME_GROUP validates', () => {
  const schema = yup.object().shape({ field: NAME_GROUP });

  it('should pass for a name of 100 characters', async () => {
    const result = await schema.isValid({ field: 'a'.repeat(100) });
    expect(result).toEqual(true);
  });
  it('should fail for a name of 101 characters', async () => {
    await expect(
      schema.validate({ field: 'a'.repeat(101) }),
    ).rejects.toMatchObject({ errors: [NAME_BASE.maxCountError] });
  });
  it('should fail for a name with a newline inside', async () => {
    await expect(
      schema.validate({ field: 'invalid\nname' }),
    ).rejects.toMatchObject({ errors: [NAME_BASE.regexError] });
  });
});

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

describe('UUID_GROUP validates', () => {
  const schema = yup.object().shape({ data: UUID_GROUP });

  it('should pass for valid uuid', async () => {
    const result = await schema.isValid({
      data: '5af22713-6fb7-4997-8f3c-70f0a335d5a3',
    });
    expect(result).toEqual(true);
  });
  it('should fail for invalid uuid', async () => {
    await expect(schema.validate({ data: 'abc' })).rejects.toMatchObject({
      errors: [UUID_BASE.regexError],
    });
  });
  // An empty string is not a valid UUID either, so the message shows that the
  // required rule is the one that rejects it.
  it.each([
    ['an empty string', { data: '' }],
    ['a missing value', {}],
  ])('should fail as required for %s', async (_label, value) => {
    await expect(schema.validate(value)).rejects.toMatchObject({
      errors: [REQUIRED_ERROR],
    });
  });
  it.each([
    ['null', { data: null }],
    ['a number', { data: 123 }],
  ])('should fail for %s because it is not text', async (_label, value) => {
    await expect(schema.validate(value)).rejects.toMatchObject({
      type: 'typeError',
    });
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
