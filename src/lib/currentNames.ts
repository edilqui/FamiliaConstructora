import type { Activity, Category, Project, Stage, Transaction } from '../types';

interface Catalogs {
  projects: Pick<Project, 'id' | 'name'>[];
  categories: Pick<Category, 'id' | 'name'>[];
  stages: Pick<Stage, 'id' | 'name'>[];
  activities: Pick<Activity, 'id' | 'name'>[];
}

/**
 * Cada gasto guarda una copia del nombre de su proyecto, categoría y actividad.
 * Si después se renombran, la copia queda vieja: aquí manda el nombre actual,
 * y la copia solo se usa si el original ya no existe.
 */
export function withCurrentNames(transactions: Transaction[], catalogs: Catalogs): Transaction[] {
  const names = (items: { id: string; name: string }[]) => new Map(items.map((i) => [i.id, i.name]));
  const projects = names(catalogs.projects);
  const categories = names(catalogs.categories);
  const stages = names(catalogs.stages);
  const activities = names(catalogs.activities);

  return transactions.map((t) => {
    if (t.type !== 'expense') return t;
    const current = {
      project: projects.get(t.projectId ?? '') ?? t.project,
      categoryName: categories.get(t.categoryId ?? '') ?? t.categoryName,
      stageName: stages.get(t.stageId ?? '') ?? t.stageName,
      activityName: activities.get(t.activityId ?? '') ?? t.activityName,
    };
    const same = current.project === t.project && current.categoryName === t.categoryName
      && current.stageName === t.stageName && current.activityName === t.activityName;
    return same ? t : { ...t, ...current };
  });
}
