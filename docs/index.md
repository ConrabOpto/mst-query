# Learn mst-query

A list of issues and an issue detail page can show the same title. When someone renames the issue, both screens should show the new name. In mst-query, each query keeps track of its own request, and both screens can read the same issue model.

## Start with one screen

[Write your first query](/guide/first-query) to fetch an issue, put it in a store, and display its title. The example uses the **v5 alpha** from the repository. If you already use v4, start with the [migration guide](/migration).

## Follow the data

1. **A query calls your endpoint.** You describe the request and tell mst-query how to fetch the response. You can use REST, GraphQL, or an existing client.
2. **The response updates the tree.** A model store keeps an issue under its identifier. A query whose data is an issue reference points to that instance. [Models and references](/guide/models)
3. **React reads the model.** MobX tracks the observable fields an `observer` component reads during render. When the title changes, the components displaying it update.

## Choose a guide

| When you need to… | Read |
| --- | --- |
| Share one request across mounted screens | [Sharing queries](/guide/sharing) |
| Keep showing the last result during a refresh | [Freshness and errors](/guide/freshness) |
| Save an edit or change a list after a save | [Mutations](/guide/mutations) |
| Load the next page of a list | [Pagination](/guide/pagination) |
| Send data from a server component | [Server rendering](/guide/server-rendering) |

Coming from TanStack Query? [Compare the two data models](/guide/react-query). For a specific function, option, or return type, use the [API reference](/reference/).
