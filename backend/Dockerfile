FROM mcr.microsoft.com/dotnet/sdk:11.0 AS build
ARG TARGETARCH
WORKDIR /src
COPY backend/Directory.Build.props backend/
COPY backend/src/ backend/src/
RUN RID=$([ "$TARGETARCH" = "arm64" ] && echo "linux-arm64" || echo "linux-x64") \
    && dotnet restore backend/src/FoodVision.App/FoodVision.App.csproj -r "$RID" \
    && dotnet publish backend/src/FoodVision.App/FoodVision.App.csproj -c Release -r "$RID" --self-contained true -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:11.0
WORKDIR /app
COPY --from=build /app/publish ./
EXPOSE 8080
ENTRYPOINT ["./FoodVision.App"]
