import type { QueryStateSource } from "../common/QueryState";

/**
 * A list that is already on screen stays on screen when a later poll fails: with data, the read has an answer, so
 * `QueryState` gets the data alone. Without data it gets the query as it is: loading, the error, or "never asked".
 */
export function dataOnly<T>(query: QueryStateSource<T>): QueryStateSource<T> {
  return query.data === undefined || query.data === null ? query : { data: query.data };
}
