import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import { PasswordService } from './password.service';

describe('PasswordService', () => {
  const service = new PasswordService({ get: () => 'test' } as unknown as ConfigService);

  it('verifies a matching password and rejects a wrong one', async () => {
    const hash = await service.hash('CorrectHorse1!');
    await expect(service.verify('CorrectHorse1!', hash)).resolves.toBe(true);
    await expect(service.verify('wrong', hash)).resolves.toBe(false);
  });

  it('runs a real bcrypt comparison with the same cost when the user does not exist', async () => {
    const compare = jest.spyOn(bcrypt, 'compare');
    const hash = await service.hash('x');

    await expect(service.verify('anything', undefined)).resolves.toBe(false);

    const dummyHash = compare.mock.calls.at(-1)?.[1] as string;
    expect(bcrypt.getRounds(dummyHash)).toBe(bcrypt.getRounds(hash));
    compare.mockRestore();
  });

  it('uses cost 12 outside tests', async () => {
    const prod = new PasswordService({ get: () => 'production' } as unknown as ConfigService);
    expect(bcrypt.getRounds(await prod.hash('x'))).toBe(12);
  });
});
