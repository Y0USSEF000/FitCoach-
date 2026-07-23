# Alpine images are ~100 MB vs ~800 MB — far less to download, so the build is
# faster and much less likely to hit a free-tier "Job timeout" on Hugging Face.
FROM mcr.microsoft.com/dotnet/sdk:8.0-alpine AS build
WORKDIR /src
COPY ["FitWolf.Api.csproj", "."]
RUN dotnet restore
COPY . .
# --no-restore: restore already ran above.  UseAppHost=false: skip building the
# native launcher exe (we start with `dotnet FitWolf.Api.dll`) to save time.
RUN dotnet publish -c Release -o /app/publish --no-restore /p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:8.0-alpine AS final
WORKDIR /app
COPY --from=build /app/publish .
EXPOSE 10000
ENV ASPNETCORE_URLS=http://0.0.0.0:10000
ENTRYPOINT ["dotnet", "FitWolf.Api.dll"]
