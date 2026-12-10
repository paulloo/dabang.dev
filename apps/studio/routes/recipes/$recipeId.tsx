import { createFileRoute } from "@tanstack/react-router";
import { RecipeEditorView } from "../../components/recipes/RecipeEditorView";

function RecipeEditorRouteComponent() {
  const { recipeId } = Route.useParams();
  return <RecipeEditorView recipeId={recipeId} />;
}

export const Route = createFileRoute("/recipes/$recipeId")({
  component: RecipeEditorRouteComponent,
});
