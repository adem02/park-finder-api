import { join } from 'node:path';
import { DrizzleService } from '../src/infrastructure/orm/drizzle/Drizzle.service';
import { DUPLICATE_RADIUS_BY_KIND } from '../src/domain/constants/parking.constants';
import {
  ImportMeta,
  ImportSource,
  openImportSource,
} from './import/import-source';
import { importParkings, validateImportSource } from './import/parkings-import';

/**
 * Importe des parkings réels, production comprise : aucune donnée fictive, contrairement à `yarn seed`.
 * Les fichiers viennent de parkings-data/scripts/build_import.py (dépôt workspace) : NDJSON compressé
 * (`<zone>-gratuits.ndjson.gz`), lu en flux ; les fichiers JSON de première génération restent lus.
 * La logique est dans seed/import/ (testée en intégration).
 *
 * - **Simulation par défaut** : tout est exécuté puis annulé, le bilan est donc exact. `--apply` pour écrire.
 * - **Deux passes** : tous les fichiers sont lus et validés d'abord ; rien n'est écrit si l'un est invalide.
 * - **Rejouable** : un lieu est ignoré si son id existe déjà ou s'il y a un lieu trop proche
 *   (même règle anti-doublon que l'ajout dans l'app : 50 m pour un parking, 15 m pour une place en rue).
 * - **Gratuité partielle** : validée par le domaine (`FreeConditionsVO`), comme un ajout dans l'app.
 * - **Corrections** (lignes `correction`) : seulement les lieux encore détenus par le compte système.
 * - **Auteur** : le compte système « PlaceGratos », sans identifiants (personne ne peut s'y connecter),
 *   et sans points : il n'apparaît pas au classement.
 *
 * Usage : `yarn import:parkings [fichier…] [--apply]` (plusieurs fichiers : une transaction et un bilan
 * par fichier).
 */

const DEFAULT_FILE = join(__dirname, 'production', 'reims-free-parkings.json');

async function main(): Promise<void> {
  const apply = process.argv.includes('--apply');
  const files = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));

  // Première passe : chaque fichier est lu en flux et validé, avant toute écriture.
  const sources: {
    source: ImportSource;
    counts: { parkings: number; corrections: number };
    meta: ImportMeta;
  }[] = [];
  for (const file of files.length > 0 ? files : [DEFAULT_FILE]) {
    const source = await openImportSource(file);
    try {
      const counts = await validateImportSource(source);
      sources.push({ source, counts, meta: await source.meta() });
    } catch (error) {
      throw new Error(`${file} : ${(error as Error).message}`);
    }
  }

  const drizzleService = new DrizzleService();
  try {
    for (const { source, counts, meta } of sources) {
      const report = await importParkings(drizzleService, source, { apply });
      const mode = apply ? 'Import' : 'Simulation (rien n’est écrit)';
      const verb = apply ? 'ajoutés' : 'seraient ajoutés';
      console.log(
        `${mode} : ${source.label} (${meta.city}), ${counts.parkings} lieux et ${counts.corrections} corrections dans le fichier.`,
      );
      console.log(`- ${report.inserted.length} ${verb}`);
      console.log(
        `- ${report.skipped.length} ignorés (déjà présents, ou lieu à moins de ${DUPLICATE_RADIUS_BY_KIND.parking} m pour un parking, ${DUPLICATE_RADIUS_BY_KIND.street} m pour une place en rue)`,
      );
      if (counts.corrections > 0) {
        console.log(
          `- ${report.corrected.length} corrigés, ${report.notCorrected.length} non corrigés (absents ou plus détenus par le compte système)`,
        );
        if (report.notCorrected.length > 0) {
          console.log(`  ${report.notCorrected.join(', ')}`);
        }
      }
    }
    if (!apply) console.log('Relancer avec --apply pour écrire.');
  } finally {
    await drizzleService.onModuleDestroy();
  }
}

main().catch((error: unknown) => {
  console.error('Import failed:', error);
  process.exit(1);
});
