
"use client";

import { useEffect, useState, type FormEvent, type ChangeEvent } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  ImagePlus,
  ListTodo,
  Loader2,
  Save,
  X,
} from "lucide-react";
import { toast } from "sonner";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface Project {
  id: string | number;
  title: string;
}

interface TaskStatus {
  id: string | number;
  status_name: string;
  color: string | null;
}

interface UserOption {
  id: string;
  full_name: string | null;
  email: string;
}

async function responseError(response: Response) {
  const body = await response.json().catch(() => null);

  return typeof body?.error === "string"
    ? body.error
    : "Request failed";
}

export default function CreateTaskPage() {
  const router = useRouter();

  const [projects, setProjects] = useState<Project[]>([]);
  const [statuses, setStatuses] = useState<TaskStatus[]>([]);
  const [users, setUsers] = useState<UserOption[]>([]);

  const [loadingOptions, setLoadingOptions] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [projectId, setProjectId] = useState("");
  const [statusId, setStatusId] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [priority, setPriority] = useState("medium");
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");

  const [imagePath, setImagePath] = useState("");
  const [imagePreview, setImagePreview] = useState("");

  useEffect(() => {
    async function loadOptions() {
      try {
        const [
          projectResponse,
          statusResponse,
          usersResponse,
        ] = await Promise.all([
          fetch("/api/projects", {
            credentials: "same-origin",
          }),
          fetch("/api/task-status", {
            credentials: "same-origin",
          }),
          fetch("/api/tasks/assignees", {
            credentials: "same-origin",
          }),
        ]);

        if (!projectResponse.ok) {
          throw new Error(await responseError(projectResponse));
        }

        if (!statusResponse.ok) {
          throw new Error(await responseError(statusResponse));
        }

        if (!usersResponse.ok) {
          throw new Error(await responseError(usersResponse));
        }

        const projectBody = await projectResponse.json();
        const statusBody = await statusResponse.json();
        const usersBody = await usersResponse.json();

        setProjects(
          Array.isArray(projectBody.projects)
            ? projectBody.projects
            : []
        );

        setStatuses(
          Array.isArray(statusBody.statuses)
            ? statusBody.statuses
            : []
        );

        setUsers(
          Array.isArray(usersBody.users)
            ? usersBody.users
            : []
        );
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Could not load project and status options."
        );
      } finally {
        setLoadingOptions(false);
      }
    }

    void loadOptions();
  }, []);

  async function handleImageUpload(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const input = event.currentTarget;
    const file = input.files?.[0];

    if (!file) return;

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.type)) {
      toast.error("Please select a JPG, PNG or WEBP image.");
      input.value = "";
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      toast.error("Image size must be 5 MB or less.");
      input.value = "";
      return;
    }

    setUploading(true);

    try {
      const formData = new FormData();

      formData.append("file", file);
      formData.append("bucket", "task-images");

      const response = await fetch("/api/storage/upload", {
        method: "POST",
        credentials: "same-origin",
        body: formData,
      });

      if (!response.ok) {
        throw new Error(await responseError(response));
      }

      const result = await response.json();

      if (!result.path || !result.publicUrl) {
        throw new Error("Invalid image upload response.");
      }

      setImagePath(result.path);
      setImagePreview(result.publicUrl);

      toast.success("Image uploaded successfully.");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Image upload failed."
      );
    } finally {
      setUploading(false);
      input.value = "";
    }
  }

  function removeImage() {
    setImagePath("");
    setImagePreview("");
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!title.trim()) {
      toast.error("Please enter a task title.");
      return;
    }

    setSaving(true);

    try {
      const response = await fetch("/api/tasks", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          image: imagePath || null,
          project_id: projectId || null,
          status_id: statusId || null,
          assigned_to: assignedTo || null,
          priority,
          start_date: startDate || null,
          due_date: dueDate || null,
        }),
      });

      if (!response.ok) {
        throw new Error(await responseError(response));
      }

      toast.success("Task created successfully.");

      router.push("/tasks");
      router.refresh();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not create task."
      );
    } finally {
      setSaving(false);
    }
  }

  const selectedStatus = statuses.find(
    (status) => String(status.id) === statusId
  );

  return (
    <div className="min-w-0 space-y-6 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <ListTodo className="h-6 w-6 text-primary" />

            <h1 className="text-2xl font-semibold tracking-tight">
              Create Task
            </h1>
          </div>

          <p className="mt-1 text-sm text-muted-foreground">
            Add a new task and organize your work.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => router.push("/tasks")}
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back to Tasks
        </Button>
      </div>

      <form onSubmit={handleSubmit} className="min-w-0 space-y-6">
        {/* Basic details */}
        <section className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-4 md:p-6">
          <div>
            <h2 className="font-semibold">
              Task Information
            </h2>

            <p className="text-sm text-muted-foreground">
              Enter the basic details of your task.
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="task-title">
              Task Title{" "}
              <span className="text-destructive">*</span>
            </Label>

            <Input
              id="task-title"
              placeholder="Enter task title"
              maxLength={255}
              required
              value={title}
              onChange={(event) =>
                setTitle(event.target.value)
              }
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="task-description">
              Description
            </Label>

            <Textarea
              id="task-description"
              placeholder="Enter task description"
              rows={5}
              value={description}
              onChange={(event) =>
                setDescription(event.target.value)
              }
            />
          </div>
        </section>

        {/* Project and status */}
        <section className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-4 md:p-6">
          <div>
            <h2 className="font-semibold">
              Task Organization
            </h2>

            <p className="text-sm text-muted-foreground">
              Select a project, status and priority.
            </p>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-5 sm:grid-cols-2">
            {/* Project */}
            <div className="min-w-0 space-y-2">
              <Label htmlFor="task-project">
                Project
              </Label>

              <Select
                value={projectId || "none"}
                onValueChange={(value) =>
                  setProjectId(
                    value === "none" || value == null
                      ? ""
                      : value
                  )
                }
                disabled={loadingOptions}
              >
                <SelectTrigger
                  id="task-project"
                  className="h-11 w-full min-w-0"
                >
                  <SelectValue placeholder="No project" />
                </SelectTrigger>

                <SelectContent className="max-w-[calc(100vw-2rem)]">
                  <SelectItem value="none">
                    No project
                  </SelectItem>

                  {projects.map((project) => (
                    <SelectItem
                      key={project.id}
                      value={String(project.id)}
                    >
                      {project.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Task Status */}
            <div className="min-w-0 space-y-2">
              <Label htmlFor="task-status">
                Task Status
              </Label>

              <Select
                value={statusId || "none"}
                onValueChange={(value) =>
                  setStatusId(
                    value === "none" || value == null
                      ? ""
                      : value
                  )
                }
                disabled={loadingOptions}
              >
                <SelectTrigger
                  id="task-status"
                  className="h-11 w-full min-w-0"
                >
                  <SelectValue placeholder="No status" />
                </SelectTrigger>

                <SelectContent className="max-w-[calc(100vw-2rem)]">
                  <SelectItem value="none">
                    No status
                  </SelectItem>

                  {statuses.map((status) => (
                    <SelectItem
                      key={status.id}
                      value={String(status.id)}
                    >
                      {status.status_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {selectedStatus && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        selectedStatus.color || "#64748b",
                    }}
                  />

                  <span className="min-w-0 break-words">
                    Selected: {selectedStatus.status_name}
                  </span>
                </div>
              )}
            </div>

            {/* Priority */}
            <div className="min-w-0 space-y-2">
              <Label htmlFor="task-priority">
                Priority
              </Label>

              <Select
                value={priority}
                onValueChange={(value) =>
                  setPriority(value ?? "medium")
                }
              >
                <SelectTrigger
                  id="task-priority"
                  className="h-11 w-full min-w-0"
                >
                  <SelectValue placeholder="Select priority" />
                </SelectTrigger>

                <SelectContent className="max-w-[calc(100vw-2rem)]">
                  <SelectItem value="low">
                    Low
                  </SelectItem>

                  <SelectItem value="medium">
                    Medium
                  </SelectItem>

                  <SelectItem value="high">
                    High
                  </SelectItem>

                  <SelectItem value="urgent">
                    Urgent
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Assigned To */}
            <div className="min-w-0 space-y-2">
              <Label htmlFor="task-assigned-to">
                Assigned To
              </Label>

              <Select
                value={assignedTo || "none"}
                onValueChange={(value) =>
                  setAssignedTo(
                    value === "none" || value == null
                      ? ""
                      : value
                  )
                }
                disabled={loadingOptions}
              >
                <SelectTrigger
                  id="task-assigned-to"
                  className="h-11 w-full min-w-0"
                >
                  <SelectValue placeholder="Unassigned" />
                </SelectTrigger>

                <SelectContent className="max-w-[calc(100vw-2rem)]">
                  <SelectItem value="none">
                    Unassigned
                  </SelectItem>

                  {users.map((user) => (
                    <SelectItem
                      key={user.id}
                      value={user.id}
                    >
                      {user.full_name?.trim() || user.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>

        {/* Dates */}
        <section className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-4 md:p-6">
          <div>
            <h2 className="font-semibold">
              Schedule
            </h2>

            <p className="text-sm text-muted-foreground">
              Set the task start and due dates.
            </p>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-5 md:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <Label htmlFor="task-start-date">
                <CalendarDays className="mr-2 inline h-4 w-4" />
                Start Date
              </Label>

              <Input
                id="task-start-date"
                type="date"
                value={startDate}
                onChange={(event) =>
                  setStartDate(event.target.value)
                }
              />
            </div>

            <div className="min-w-0 space-y-2">
              <Label htmlFor="task-due-date">
                <CalendarDays className="mr-2 inline h-4 w-4" />
                Due Date
              </Label>

              <Input
                id="task-due-date"
                type="date"
                value={dueDate}
                min={startDate || undefined}
                onChange={(event) =>
                  setDueDate(event.target.value)
                }
              />
            </div>
          </div>
        </section>

        {/* Image upload */}
        <section className="min-w-0 space-y-5 rounded-xl border border-border bg-card p-4 md:p-6">
          <div>
            <h2 className="font-semibold">
              Task Image
            </h2>

            <p className="text-sm text-muted-foreground">
              Upload an optional image for this task.
              JPG, PNG or WEBP, up to 5 MB.
            </p>
          </div>

          {imagePreview ? (
            <div className="relative w-fit">
              <img
                src={imagePreview}
                alt="Task preview"
                className="h-40 w-56 rounded-lg border border-border object-cover"
              />

              <Button
                type="button"
                variant="destructive"
                size="icon"
                className="absolute -right-2 -top-2 h-7 w-7 rounded-full"
                onClick={removeImage}
                aria-label="Remove image"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <label
              htmlFor="task-image"
              className="flex min-h-32 cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-border p-6 text-center transition-colors hover:border-primary hover:bg-muted/30"
            >
              {uploading ? (
                <Loader2 className="mb-2 h-8 w-8 animate-spin text-primary" />
              ) : (
                <ImagePlus className="mb-2 h-8 w-8 text-muted-foreground" />
              )}

              <span className="text-sm font-medium">
                {uploading
                  ? "Uploading image..."
                  : "Click to upload image"}
              </span>

              <span className="mt-1 text-xs text-muted-foreground">
                JPG, PNG or WEBP
              </span>
            </label>
          )}

          <input
            id="task-image"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={handleImageUpload}
            disabled={uploading}
          />
        </section>

        {/* Actions */}
        <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
          <Button
            type="button"
            variant="outline"
            onClick={() => router.push("/tasks")}
            disabled={saving}
          >
            Cancel
          </Button>

          <Button
            type="submit"
            disabled={saving || uploading}
          >
            {saving ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Save className="mr-2 h-4 w-4" />
            )}

            {saving ? "Creating..." : "Create Task"}
          </Button>
        </div>
      </form>
    </div>
  );
}
