import { UsernamePolicy } from '../../../../src/domain/policies/UsernamePolicy';

describe('UsernamePolicy', () => {
  describe('isReserved', () => {
    it.each([
      'PlaceGratos',
      'placegratos',
      'PLACEGRATOS',
      'PIaceGratos', // capital i instead of l
      'P1aceGrat0s',
      'PlaceGr4tos',
      'Place Gratos',
      'place_gratos',
      'place.gratos',
      'Placé-Gratos',
      'ＰｌａｃｅＧｒａｔｏｓ', // fullwidth letters
      'PlaceGratos_officiel',
      'la-vraie-placegratos',
    ])('should reserve "%s" (looks like the system account)', (username) => {
      expect(UsernamePolicy.isReserved(username)).toBe(true);
    });

    it.each([
      'compte-supprime-0123456789ab',
      'Compte Supprimé',
      'compte_supprime_x',
      'COMPTE-SUPPR1ME-abc',
    ])('should reserve "%s" (looks like a deleted account)', (username) => {
      expect(UsernamePolicy.isReserved(username)).toBe(true);
    });

    it.each([
      'john_doe',
      'Alice',
      'gratos',
      'place',
      'Gratos-Place',
      'placeur51',
      'moncomptesupprime', // only the prefix is reserved
    ])('should let anyone take "%s"', (username) => {
      expect(UsernamePolicy.isReserved(username)).toBe(false);
    });
  });
});
