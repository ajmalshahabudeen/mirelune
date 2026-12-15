"use client";

import type { ReactNode } from "react";
import {
  CheckboxContext,
  CheckboxFieldContext,
  Provider,
} from "react-aria-components";
import {
  ArrowsDownUpIcon,
  CaretDownIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CaretUpIcon,
  SlidersHorizontalIcon,
} from "@phosphor-icons/react";
import {
  columnFilteringFeature,
  columnVisibilityFeature,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_includesString,
  globalFilteringFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  tableFeatures,
  type Column,
  type ReactTable,
  type RowData,
} from "@tanstack/react-table";
import { Button } from "@workspace/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";

export const dataTableFeatures = tableFeatures({
  columnFilteringFeature,
  globalFilteringFeature,
  columnVisibilityFeature,
  rowSelectionFeature,
  rowSortingFeature,
  rowPaginationFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    datetime: sortFn_datetime,
  },
});

export type DataTableFeatures = typeof dataTableFeatures;

export function DataTableColumnHeader<TData extends RowData, TValue = unknown>({
  column,
  title,
  className,
}: {
  column: Column<DataTableFeatures, TData, TValue>;
  title: string;
  className?: string;
}) {
  if (!column.getCanSort()) {
    return <span className={className}>{title}</span>;
  }

  const sorted = column.getIsSorted();

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn("-ml-2 h-8 px-2 font-medium", className)}
      onPress={() => column.toggleSorting(sorted === "asc")}
    >
      <span>{title}</span>
      {sorted === "asc" ? (
        <CaretUpIcon className="size-3.5 text-primary" />
      ) : sorted === "desc" ? (
        <CaretDownIcon className="size-3.5 text-primary" />
      ) : (
        <ArrowsDownUpIcon className="size-3.5 text-muted-foreground" />
      )}
    </Button>
  );
}

export function DataTableViewOptions<TData extends RowData>({
  table,
  labels,
}: {
  table: ReactTable<DataTableFeatures, TData>;
  labels?: Record<string, string>;
}) {
  const toggleable = table
    .getAllColumns()
    .filter((col) => typeof col.accessorFn !== "undefined" && col.getCanHide());

  if (toggleable.length === 0) return null;

  const selectedKeys = new Set(
    toggleable.filter((col) => col.getIsVisible()).map((col) => col.id),
  );

  return (
    <DropdownMenuTrigger>
      <Button type="button" variant="outline" size="sm">
        <SlidersHorizontalIcon />
        <span>Columns</span>
      </Button>
      <DropdownMenu
        placement="bottom end"
        selectionMode="multiple"
        selectedKeys={selectedKeys}
        onSelectionChange={(keys) => {
          const visibility: Record<string, boolean> = {};
          for (const col of toggleable) {
            visibility[col.id] = keys === "all" ? true : keys.has(col.id);
          }
          table.setColumnVisibility(visibility);
        }}
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel>Toggle columns</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {toggleable.map((col) => (
            <DropdownMenuItem key={col.id} id={col.id}>
              {labels?.[col.id] ?? col.id}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenu>
    </DropdownMenuTrigger>
  );
}

export function DataTable<TData extends RowData>({
  table,
  ariaLabel,
  rowHeaderColumnId,
  toolbar,
  emptyState,
  pageSizes = [10, 25, 50],
}: {
  table: ReactTable<DataTableFeatures, TData>;
  ariaLabel: string;
  rowHeaderColumnId?: string;
  toolbar?: ReactNode;
  emptyState?: ReactNode;
  pageSizes?: number[];
}) {
  const headerGroup = table.getHeaderGroups()[0];
  const rows = table.getRowModel().rows;
  const filteredTotal = table.getFilteredRowModel().rows.length;
  const selectedCount = table.getFilteredSelectedRowModel().rows.length;
  const pageIndex = table.state.pagination.pageIndex;
  const pageSize = table.state.pagination.pageSize;
  const pageCount = Math.max(1, table.getPageCount());

  return (
    <div className="flex flex-col gap-4">
      {toolbar ? (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {toolbar}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <Table aria-label={ariaLabel}>
          <TableHeader>
            {headerGroup
              ? headerGroup.headers.map((header, idx) => {
                  const isRowHeader = rowHeaderColumnId
                    ? header.column.id === rowHeaderColumnId
                    : idx === 0;
                  return (
                    <TableHead
                      key={header.id}
                      id={header.id}
                      isRowHeader={isRowHeader}
                      className={cn(
                        header.column.id === "actions" && "text-right",
                      )}
                    >
                      {header.isPlaceholder ? null : (
                        <Provider
                          values={[
                            [CheckboxContext, null],
                            [CheckboxFieldContext, null],
                          ]}
                        >
                          <table.FlexRender header={header} />
                        </Provider>
                      )}
                    </TableHead>
                  );
                })
              : null}
          </TableHeader>
          <TableBody
            renderEmptyState={() =>
              emptyState ?? (
                <span className="text-sm text-muted-foreground">
                  No results found.
                </span>
              )
            }
          >
            {rows.map((row) => (
              <TableRow
                key={row.id}
                id={row.id}
                data-state={row.getIsSelected() ? "selected" : undefined}
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell
                    key={cell.id}
                    id={cell.id}
                    className={cn(
                      cell.column.id === "actions" && "text-right",
                    )}
                  >
                    <Provider
                      values={[
                        [CheckboxContext, null],
                        [CheckboxFieldContext, null],
                      ]}
                    >
                      <table.FlexRender cell={cell} />
                    </Provider>
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="flex flex-col gap-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p className="tabular-nums">
          {selectedCount} of {filteredTotal} row(s) selected
        </p>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span>Rows</span>
            <Select
              aria-label="Rows per page"
              selectedKey={String(pageSize)}
              onSelectionChange={(key) => {
                if (key !== null) {
                  table.setPageSize(Number(key));
                }
              }}
              className="w-20"
            >
              <SelectTrigger size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizes.map((size) => (
                  <SelectItem
                    key={size}
                    id={String(size)}
                    textValue={String(size)}
                  >
                    {String(size)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <span className="tabular-nums">
            Page {pageIndex + 1} of {pageCount}
          </span>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              isDisabled={!table.getCanPreviousPage()}
              onPress={() => table.previousPage()}
            >
              <CaretLeftIcon />
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              isDisabled={!table.getCanNextPage()}
              onPress={() => table.nextPage()}
            >
              Next
              <CaretRightIcon />
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
