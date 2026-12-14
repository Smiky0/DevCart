export interface CategoryOption {
    name: string;
    slug: string;
}

export const DEFAULT_CATEGORIES: CategoryOption[] = [
    { name: "Templates", slug: "templates" },
    { name: "Icons", slug: "icons" },
    { name: "UI Kits", slug: "ui-kits" },
    { name: "Education", slug: "education" },
    { name: "3D Assets", slug: "3d-assets" },
    { name: "Fonts", slug: "fonts" },
    { name: "Illustrations", slug: "illustrations" },
    { name: "Audio", slug: "audio" },
    { name: "Video", slug: "video" },
    { name: "Photos", slug: "photos" },
    { name: "Plugins", slug: "plugins" },
    { name: "Other", slug: "other" },
];
