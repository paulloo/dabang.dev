import { createFileRoute } from "@tanstack/react-router";
import { RecipeLibraryView } from "../../components/recipes/RecipeLibraryView";

export const Route = createFileRoute("/recipes/")({
  component: RecipeLibraryView,
});
