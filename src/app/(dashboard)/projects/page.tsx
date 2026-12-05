"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FolderKanban, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

type ProjectStatus = "pending" | "in_progress" | "finished";
interface Project {
  id: string;
  title: string;
  description: string | null;
  status: ProjectStatus;
  start_date: string | null;
  end_date: string | null;
  created_at: string;
  updated_at: string;
}

const statusNames: Record<ProjectStatus, string> = {
  pending: "Pending",
  in_progress: "In progress",
  finished: "Finished",
};
const statusClasses: Record<ProjectStatus, string> = {
  pending: "bg-muted text-muted-foreground",
  in_progress: "bg-amber-500/10 text-amber-600",
  finished: "bg-emerald-500/10 text-emerald-600",
};
const dateValue = (value: string | null) => value ? value.slice(0, 10) : "";

async function responseError(response: Response) {
  const body = await response.json().catch(() => null);
  return body && typeof body.error === "string" ? body.error : "Request failed";
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ProjectStatus>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<ProjectStatus>("pending");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");

  const loadProjects = useCallback(async () => {
    try {
      const response = await fetch("/api/projects", { credentials: "same-origin" });
      if (!response.ok) throw new Error(await responseError(response));
      const body = await response.json();
      setProjects(Array.isArray(body.projects) ? body.projects : []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load projects.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadProjects(); }, [loadProjects]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return projects.filter((project) =>
      (!term || project.title.toLowerCase().includes(term) ||
        (project.description || "").toLowerCase().includes(term)) &&
      (statusFilter === "all" || project.status === statusFilter),
    );
  }, [projects, search, statusFilter]);

  function openCreate() {
    setEditing(null);
    setTitle(""); setDescription(""); setStatus("pending");
    setStartDate(""); setEndDate(""); setDialogOpen(true);
  }

  function openEdit(project: Project) {
    setEditing(project);
    setTitle(project.title);
    setDescription(project.description || "");
    setStatus(project.status);
    setStartDate(dateValue(project.start_date));
    setEndDate(dateValue(project.end_date));
    setDialogOpen(true);
  }

  async function saveProject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) { toast.error("Please enter a project title."); return; }
    setSaving(true);
    try {
      const response = await fetch(editing ? `/api/projects/${editing.id}` : "/api/projects", {
        method: editing ? "PATCH" : "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(), description: description.trim() || null, status,
          start_date: startDate || null, end_date: endDate || null,
        }),
      });
      if (!response.ok) throw new Error(await responseError(response));
      toast.success(editing ? "Project updated." : "Project created.");
      setDialogOpen(false);
      await loadProjects();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save project.");
    } finally { setSaving(false); }
  }

  async function deleteProject(project: Project) {
    if (!window.confirm(`Delete “${project.title}”? This cannot be undone.`)) return;
    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: "DELETE", credentials: "same-origin",
      });
      if (!response.ok) throw new Error(await responseError(response));
      setProjects((current) => current.filter((item) => item.id !== project.id));
      toast.success("Project deleted.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete project.");
    }
  }

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <FolderKanban className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">Create and track your projects.</p>
        </div>
        <Button className="w-full sm:w-auto" onClick={openCreate}><Plus className="mr-2 h-4 w-4" />Create Project</Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search projects..." className="pl-9" />
        </div>
        <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as "all" | ProjectStatus)}>
          <SelectTrigger className="w-full sm:w-48"><SelectValue placeholder="Filter by status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="in_progress">In progress</SelectItem>
            <SelectItem value="finished">Finished</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h2 className="font-medium">Project List</h2>
          <p className="text-xs text-muted-foreground">{filtered.length} projects</p>
        </div>
        {loading ? <p className="px-4 py-12 text-center text-sm text-muted-foreground">Loading projects…</p>
          : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-3 rounded-full bg-muted p-4"><FolderKanban className="h-7 w-7 text-muted-foreground" /></div>
              <h3 className="font-medium">{projects.length ? "No matching projects" : "No projects yet"}</h3>
              <p className="mt-1 max-w-sm text-sm text-muted-foreground">{projects.length ? "Try another search or status filter." : "Create your first project to get started."}</p>
              {!projects.length && <Button className="mt-4" onClick={openCreate}><Plus className="mr-2 h-4 w-4" />Create your first project</Button>}
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((project) => (
                <li key={project.id} className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium">{project.title}</p>
                    {project.description && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{project.description}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                      <span className={`rounded-full px-2 py-1 ${statusClasses[project.status]}`}>{statusNames[project.status]}</span>
                      {project.start_date && <span className="text-muted-foreground">Start: {dateValue(project.start_date)}</span>}
                      {project.end_date && <span className="text-muted-foreground">End: {dateValue(project.end_date)}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 sm:shrink-0">
                    <Button variant="outline" size="sm" onClick={() => openEdit(project)}><Pencil className="mr-2 h-4 w-4" />Edit</Button>
                    <Button variant="ghost" size="icon" aria-label={`Delete ${project.title}`} onClick={() => void deleteProject(project)}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <form onSubmit={saveProject}>
            <DialogHeader>
              <DialogTitle>{editing ? "Edit Project" : "Create Project"}</DialogTitle>
              <DialogDescription>{editing ? "Update the project details." : "Add a project to your account."}</DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2"><Label htmlFor="project-title">Title</Label><Input id="project-title" maxLength={255} value={title} onChange={(event) => setTitle(event.target.value)} required /></div>
              <div className="space-y-2"><Label htmlFor="project-description">Description</Label><Textarea id="project-description" value={description} onChange={(event) => setDescription(event.target.value)} rows={3} /></div>
              <div className="space-y-2"><Label>Status</Label>
                <Select value={status} onValueChange={(value) => setStatus(value as ProjectStatus)}>
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger><SelectContent>
                    <SelectItem value="pending">Pending</SelectItem><SelectItem value="in_progress">In progress</SelectItem><SelectItem value="finished">Finished</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2"><Label htmlFor="project-start-date">Start date</Label><Input id="project-start-date" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></div>
                <div className="space-y-2"><Label htmlFor="project-end-date">End date</Label><Input id="project-end-date" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></div>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save Changes" : "Create Project"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
